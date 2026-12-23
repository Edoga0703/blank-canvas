-- =============================================================================
-- DB-007 ajuste (#54): Ajuste de retención en public.cleanup_telemetry_batch
-- - Fase A: compacta raw_payload -> '{}'::jsonb (NOT NULL) en messaging_inbox_events
--   procesados/ignorados/fallidos con más de 7 days (excluye meta-sync:%).
-- - Fase B: elimina filas livianas terminales de messaging_inbox_events > 60 days
--   (excluye meta-sync:%).
-- - Fase C: elimina automation_inbound_fallback_jobs terminales > 14 days.
-- - Fase D: elimina automation_events terminales > 45 days con NOT EXISTS en
--   automation_executions.
-- - Todos los lotes acotados a [100, 2000] con FOR UPDATE SKIP LOCKED.
-- - NUNCA toca public.mensagens.
-- - Privilegios exclusivos de service_role.
-- =============================================================================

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
  -- Fase A: vaciar raw_payload (>7 days) preservando fila liviana para dedupe
  WITH target AS (
    SELECT id
    FROM public.messaging_inbox_events
    WHERE status IN ('processed', 'ignored', 'failed')
      AND received_at < now() - interval '7 days'
      AND external_event_id NOT LIKE 'meta-sync:%'
      AND raw_payload <> '{}'::jsonb
    ORDER BY received_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.messaging_inbox_events m
  SET raw_payload = '{}'::jsonb
  FROM target t
  WHERE m.id = t.id;
  GET DIAGNOSTICS v_inbox_nulled = ROW_COUNT;

  -- Fase B: eliminar filas livianas terminales (>60 days)
  WITH target AS (
    SELECT id
    FROM public.messaging_inbox_events
    WHERE status IN ('processed', 'ignored', 'failed')
      AND received_at < now() - interval '60 days'
      AND external_event_id NOT LIKE 'meta-sync:%'
    ORDER BY received_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.messaging_inbox_events m
  USING target t
  WHERE m.id = t.id;
  GET DIAGNOSTICS v_inbox_deleted = ROW_COUNT;

  -- Fase C: eliminar automation_inbound_fallback_jobs terminales (>14 days)
  WITH target AS (
    SELECT id
    FROM public.automation_inbound_fallback_jobs
    WHERE status IN ('done', 'failed', 'cancelled')
      AND created_at < now() - interval '14 days'
    ORDER BY created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.automation_inbound_fallback_jobs j
  USING target t
  WHERE j.id = t.id;
  GET DIAGNOSTICS v_fallback_deleted = ROW_COUNT;

  -- Fase D: eliminar automation_events terminales (>45 days) sin FK en automation_executions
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
    FOR UPDATE SKIP LOCKED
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
