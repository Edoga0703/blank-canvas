-- ============================================================================
-- Fase 2: RAG indexado, Master KPIs agregados en SQL y retención ampliada
-- Nota: El índice trigram en mensagens se crea fuera de transacción con CONCURRENTLY
-- ============================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mensagens_texto_trgm
  ON public.mensagens USING gin (texto gin_trgm_ops);

-- 1. Activar índices GIN en search_agent_knowledge_chunks (Punto 7)
CREATE OR REPLACE FUNCTION public.search_agent_knowledge_chunks(
  _company_id uuid,
  _agent_id uuid,
  _query text,
  _limit integer DEFAULT 5
)
RETURNS TABLE (
  id uuid,
  source_name text,
  source_path text,
  chunk_index integer,
  content text,
  score double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH params AS (
    SELECT
      NULLIF(trim(coalesce(_query, '')), '') AS clean_q,
      GREATEST(1, LEAST(COALESCE(_limit, 5), 20)) AS max_rows
  ),
  scored AS (
    SELECT
      akc.id,
      akc.source_name,
      akc.source_path,
      akc.chunk_index,
      akc.content,
      (
        CASE
          WHEN p.clean_q IS NULL THEN 0::double precision
          ELSE coalesce(ts_rank(akc.content_tsv, websearch_to_tsquery('simple', p.clean_q)), 0)::double precision
        END
        + CASE
            WHEN p.clean_q IS NULL THEN 0::double precision
            ELSE coalesce(similarity(akc.content, p.clean_q), 0)::double precision
          END
      ) AS score
    FROM public.agent_knowledge_chunks akc
    CROSS JOIN params p
    WHERE akc.company_id = _company_id
      AND akc.agent_id = _agent_id
      AND akc.active = true
      AND (akc.valid_until IS NULL OR akc.valid_until > now())
      AND (
        p.clean_q IS NULL
        OR akc.content_tsv @@ websearch_to_tsquery('simple', p.clean_q)
        OR akc.content % p.clean_q
      )
  )
  SELECT s.id, s.source_name, s.source_path, s.chunk_index, s.content, s.score
  FROM scored s, params p
  ORDER BY s.score DESC, s.chunk_index ASC
  LIMIT (SELECT max_rows FROM params);
$function$;

REVOKE ALL ON FUNCTION public.search_agent_knowledge_chunks(uuid, uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_agent_knowledge_chunks(uuid, uuid, text, integer) TO service_role;

-- 2. RPC agregado para Master KPIs sin truncamiento por PGRST_DB_MAX_ROWS (Punto 7)
CREATE OR REPLACE FUNCTION public.master_kpis_summary()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH comp_stats AS (
    SELECT
      COUNT(*)::bigint AS total,
      COUNT(*) FILTER (WHERE status_cobranca = 'ativo')::bigint AS ativas,
      COUNT(*) FILTER (WHERE status_cobranca = 'trial')::bigint AS trial,
      COUNT(*) FILTER (WHERE status_cobranca = 'trial' AND trial_ate < now())::bigint AS trial_expirado,
      COUNT(*) FILTER (WHERE status_cobranca IN ('bloqueado', 'cancelado'))::bigint AS bloqueadas,
      COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now()))::bigint AS novas_mes
    FROM public.company
  ),
  sub_stats AS (
    SELECT
      COALESCE(SUM(p.preco_cents) FILTER (WHERE s.status = 'active'), 0)::bigint AS mrr_cents,
      COUNT(*) FILTER (WHERE s.status = 'active')::bigint AS assinaturas_ativas,
      COUNT(*) FILTER (WHERE s.status = 'past_due')::bigint AS em_atraso,
      COUNT(*) FILTER (WHERE s.status = 'canceled')::bigint AS churn
    FROM public.subscription s
    LEFT JOIN public.plan p ON p.id = s.plan_id
  )
  SELECT jsonb_build_object(
    'total', c.total,
    'ativas', c.ativas,
    'trial', c.trial,
    'trialExpirado', c.trial_expirado,
    'bloqueadas', c.bloqueadas,
    'novasMes', c.novas_mes,
    'mrrCents', s.mrr_cents,
    'assinaturasAtivas', s.assinaturas_ativas,
    'emAtraso', s.em_atraso,
    'churn', s.churn
  )
  FROM comp_stats c, sub_stats s;
$$;

REVOKE ALL ON FUNCTION public.master_kpis_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.master_kpis_summary() TO service_role;

-- 3. Ampliación de public.maintenance_cleanup() para tablas de eventos/telemetría IA y automatizaciones
DROP FUNCTION IF EXISTS public.maintenance_cleanup();

CREATE FUNCTION public.maintenance_cleanup()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_count integer := 0;
  v_deleted jsonb := '{}'::jsonb;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  BEGIN
    DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('cron_job_run_details', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('cron_job_run_details: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.audit_log WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('audit_log', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('audit_log: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.auth_log WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('auth_log', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('auth_log: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.webhook_delivery_log WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('webhook_delivery_log', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('webhook_delivery_log: ' || SQLERRM);
  END;

  -- Tablas de eventos de alto volumen (lotes acotados de 5000 filas)
  BEGIN
    DELETE FROM public.messaging_inbox_events
    WHERE ctid IN (
      SELECT ctid FROM public.messaging_inbox_events
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('messaging_inbox_events', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('messaging_inbox_events: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.automation_events
    WHERE ctid IN (
      SELECT ctid FROM public.automation_events
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('automation_events', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('automation_events: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.message_status_events
    WHERE ctid IN (
      SELECT ctid FROM public.message_status_events
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('message_status_events', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('message_status_events: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.ai_message_processing
    WHERE ctid IN (
      SELECT ctid FROM public.ai_message_processing
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('ai_message_processing', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('ai_message_processing: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.ai_turn_traces
    WHERE ctid IN (
      SELECT ctid FROM public.ai_turn_traces
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('ai_turn_traces', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('ai_turn_traces: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.ai_usage_events
    WHERE ctid IN (
      SELECT ctid FROM public.ai_usage_events
      WHERE created_at < now() - interval '90 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('ai_usage_events', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('ai_usage_events: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.automation_executions
    WHERE ctid IN (
      SELECT ctid FROM public.automation_executions
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('automation_executions', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('automation_executions: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.automation_step_runs
    WHERE ctid IN (
      SELECT ctid FROM public.automation_step_runs
      WHERE created_at < now() - interval '30 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('automation_step_runs', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('automation_step_runs: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.automation_jobs
    WHERE ctid IN (
      SELECT ctid FROM public.automation_jobs
      WHERE created_at < now() - interval '30 days'
        AND status IN ('done', 'failed', 'cancelled')
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('automation_jobs', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('automation_jobs: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.agent_webhook_outbox
    WHERE ctid IN (
      SELECT ctid FROM public.agent_webhook_outbox
      WHERE created_at < now() - interval '30 days'
        AND status IN ('sent', 'delivered', 'failed', 'dead')
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('agent_webhook_outbox', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('agent_webhook_outbox: ' || SQLERRM);
  END;

  BEGIN
    DELETE FROM public.ai_key_leases
    WHERE expires_at < now() - interval '5 minutes';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('ai_key_leases', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('ai_key_leases: ' || SQLERRM);
  END;

  RETURN jsonb_build_object('deleted', v_deleted, 'errors', v_errors);
END $$;

REVOKE EXECUTE ON FUNCTION public.maintenance_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_cleanup() TO service_role;

NOTIFY pgrst, 'reload schema';
