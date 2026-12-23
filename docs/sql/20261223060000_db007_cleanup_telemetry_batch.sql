-- =============================================================================
-- DB-007 (#53): Retenção segura em lotes para telemetria de webhooks e automações
-- - Compacta raw_payload para '{}'::jsonb (NOT NULL) em messaging_inbox_events
--   já processados/falhos com mais de 14 dias (preserva external_event_id para dedupe).
-- - Remove linhas terminais de messaging_inbox_events com mais de 60 dias.
-- - Remove automation_inbound_fallback_jobs terminais (done/failed) > 14 dias.
-- - Remove automation_events terminais > 45 dias sem referência em automation_executions.
-- - NUNCA toca public.mensagens.
-- - Invocação restrita exclusivamente a service_role (hooks/cleanup-telemetry.ts).
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_messaging_inbox_events_status_received
  ON public.messaging_inbox_events (status, received_at);

CREATE INDEX IF NOT EXISTS idx_automation_fallback_jobs_status_created
  ON public.automation_inbound_fallback_jobs (status, created_at);

CREATE OR REPLACE FUNCTION public.cleanup_telemetry_batch(p_batch_limit integer DEFAULT 2000)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer := LEAST(2000, GREATEST(100, COALESCE(p_batch_limit, 2000)));
  v_inbox_nulled integer := 0;
  v_inbox_deleted integer := 0;
  v_fallback_deleted integer := 0;
  v_events_deleted integer := 0;
BEGIN
  -- 1. Compacta raw_payload pesado (>14 dias) preservando a linha para dedupe
  WITH target AS (
    SELECT id
    FROM public.messaging_inbox_events
    WHERE status IN ('processed', 'failed')
      AND received_at < now() - interval '14 days'
      AND raw_payload <> '{}'::jsonb
    ORDER BY received_at ASC
    LIMIT v_limit
  )
  UPDATE public.messaging_inbox_events m
  SET raw_payload = '{}'::jsonb
  FROM target t
  WHERE m.id = t.id;
  GET DIAGNOSTICS v_inbox_nulled = ROW_COUNT;

  -- 2. Remove linhas terminais antigas (>60 dias) de messaging_inbox_events
  WITH target AS (
    SELECT id
    FROM public.messaging_inbox_events
    WHERE status IN ('processed', 'failed')
      AND received_at < now() - interval '60 days'
    ORDER BY received_at ASC
    LIMIT v_limit
  )
  DELETE FROM public.messaging_inbox_events m
  USING target t
  WHERE m.id = t.id;
  GET DIAGNOSTICS v_inbox_deleted = ROW_COUNT;

  -- 3. Remove automation_inbound_fallback_jobs terminais (>14 dias)
  WITH target AS (
    SELECT id
    FROM public.automation_inbound_fallback_jobs
    WHERE status IN ('done', 'failed')
      AND created_at < now() - interval '14 days'
    ORDER BY created_at ASC
    LIMIT v_limit
  )
  DELETE FROM public.automation_inbound_fallback_jobs j
  USING target t
  WHERE j.id = t.id;
  GET DIAGNOSTICS v_fallback_deleted = ROW_COUNT;

  -- 4. Remove automation_events terminais (>45 dias) sem FK em automation_executions
  WITH target AS (
    SELECT ae.id
    FROM public.automation_events ae
    WHERE ae.processing_state NOT IN ('pending', 'processing', 'claimed', 'queued')
      AND ae.created_at < now() - interval '45 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.automation_executions ex WHERE ex.event_id = ae.id
      )
    ORDER BY ae.created_at ASC
    LIMIT v_limit
  )
  DELETE FROM public.automation_events ae
  USING target t
  WHERE ae.id = t.id;
  GET DIAGNOSTICS v_events_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'inbox_payloads_nulled', v_inbox_nulled,
    'inbox_rows_deleted', v_inbox_deleted,
    'fallback_jobs_deleted', v_fallback_deleted,
    'automation_events_deleted', v_events_deleted,
    'batch_limit', v_limit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_telemetry_batch(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_telemetry_batch(integer) TO service_role;
