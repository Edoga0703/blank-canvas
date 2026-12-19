-- Tanda B: Tabla agent_async_jobs (ejecución en PM2 VPS sin ctx.waitUntil),
-- observabilidad priority/feature en ai_key_leases, heartbeat renew_ai_pool_slot,
-- claim_agent_async_jobs con crash recovery y purga (>7 días) en maintenance_cleanup().

-- 1. Observabilidad de carriles en ai_key_leases (DB-101)
ALTER TABLE public.ai_key_leases
  ADD COLUMN IF NOT EXISTS priority integer DEFAULT 2,
  ADD COLUMN IF NOT EXISTS feature text;

-- 2. Actualizar acquire_ai_pool_slot (compatible con llamadas de 4 y 5 args por DEFAULT)
DROP FUNCTION IF EXISTS public.acquire_ai_pool_slot(text, text, integer, uuid[], integer);

CREATE OR REPLACE FUNCTION public.acquire_ai_pool_slot(
  p_provider text,
  p_holder_id text,
  p_lease_seconds integer DEFAULT 90,
  p_exclude_key_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_priority integer DEFAULT 2,
  p_feature text DEFAULT NULL
)
RETURNS TABLE(lease_id uuid, key_id uuid, alias text, api_key text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_key record;
  v_lease_id uuid;
  v_now timestamptz := now();
  v_priority integer := COALESCE(p_priority, 2);
BEGIN
  DELETE FROM public.ai_key_leases l
  USING public.ai_provider_keys k
  WHERE l.key_id = k.id AND k.provider = p_provider AND l.expires_at <= v_now;

  SELECT k.id, k.alias, k.api_key
  INTO v_key
  FROM public.ai_provider_keys k
  LEFT JOIN LATERAL (
    SELECT count(*)::int4 AS active_slots
    FROM public.ai_key_leases l
    WHERE l.key_id = k.id AND l.expires_at > v_now
  ) s ON true
  WHERE k.provider = p_provider
    AND k.active = true
    AND (k.cooldown_until IS NULL OR k.cooldown_until <= v_now)
    AND NOT (k.id = ANY(COALESCE(p_exclude_key_ids, ARRAY[]::uuid[])))
    AND COALESCE(s.active_slots, 0) < CASE
      WHEN v_priority <= 1 THEN k.max_concurrency
      WHEN v_priority = 2 THEN GREATEST(1, k.max_concurrency - 1)
      ELSE 1
    END
  ORDER BY COALESCE(s.active_slots, 0) ASC, k.priority ASC, k.last_used_at ASC NULLS FIRST
  LIMIT 1
  FOR UPDATE OF k SKIP LOCKED;

  IF v_key.id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.ai_key_leases (key_id, holder_id, expires_at, priority, feature)
  VALUES (
    v_key.id,
    p_holder_id,
    v_now + make_interval(secs => GREATEST(30, LEAST(p_lease_seconds, 600))),
    v_priority,
    LEFT(p_feature, 80)
  )
  RETURNING id INTO v_lease_id;

  UPDATE public.ai_provider_keys
  SET last_used_at = v_now, total_requests = total_requests + 1, updated_at = v_now
  WHERE id = v_key.id;

  RETURN QUERY SELECT v_lease_id, v_key.id, v_key.alias, v_key.api_key;
END $function$;

REVOKE ALL ON FUNCTION public.acquire_ai_pool_slot(text, text, integer, uuid[], integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_ai_pool_slot(text, text, integer, uuid[], integer, text) TO postgres, service_role;

-- 3. Heartbeat para renovar leases activos cada 30s (TTL 90s -> recuperación <=90s)
CREATE OR REPLACE FUNCTION public.renew_ai_pool_slot(
  p_lease_id uuid,
  p_lease_seconds integer DEFAULT 90
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_updated integer := 0;
BEGIN
  IF p_lease_id IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.ai_key_leases
  SET expires_at = now() + make_interval(secs => GREATEST(30, LEAST(p_lease_seconds, 600)))
  WHERE id = p_lease_id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END $function$;

REVOKE ALL ON FUNCTION public.renew_ai_pool_slot(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_ai_pool_slot(uuid, integer) TO postgres, service_role;

-- 4. Tabla de jobs asíncronos (sin API keys dentro de input_json)
CREATE TABLE IF NOT EXISTS public.agent_async_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  user_id uuid NOT NULL,
  agent_id uuid,
  kind text NOT NULL CHECK (kind IN ('agent_copilot', 'agent_playground')),
  priority integer NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 2,
  input_json jsonb NOT NULL,
  raw_output text,
  result_json jsonb,
  error_message text,
  lease_expires_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_async_jobs_claim
  ON public.agent_async_jobs (status, priority ASC, created_at ASC)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_agent_async_jobs_created_at
  ON public.agent_async_jobs (created_at);

CREATE INDEX IF NOT EXISTS idx_agent_async_jobs_company_user
  ON public.agent_async_jobs (company_id, user_id, created_at DESC);

ALTER TABLE public.agent_async_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.agent_async_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.agent_async_jobs TO postgres, service_role;

-- 5. RPC atómica para reclamar jobs + recuperar huérfanos tras reinicio de PM2
CREATE OR REPLACE FUNCTION public.claim_agent_async_jobs(
  p_limit integer DEFAULT 3,
  p_lease_seconds integer DEFAULT 90
)
RETURNS SETOF public.agent_async_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 3), 10));
  v_lease_secs integer := GREATEST(30, LEAST(COALESCE(p_lease_seconds, 90), 300));
BEGIN
  -- Recuperar jobs huérfanos en processing cuyo lease expiró (1 reintento si attempts < max_attempts)
  UPDATE public.agent_async_jobs
  SET status = CASE WHEN attempts < max_attempts THEN 'pending' ELSE 'failed' END,
      lease_expires_at = NULL,
      error_message = CASE
        WHEN attempts < max_attempts THEN error_message
        ELSE 'Ejecución interrumpida por reinicio del worker; por favor intenta nuevamente.'
      END,
      updated_at = v_now
  WHERE status = 'processing'
    AND lease_expires_at IS NOT NULL
    AND lease_expires_at < v_now;

  RETURN QUERY
  WITH picked AS (
    SELECT j.id
    FROM public.agent_async_jobs j
    WHERE j.status = 'pending'
    ORDER BY j.priority ASC, j.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.agent_async_jobs t
  SET status = 'processing',
      attempts = t.attempts + 1,
      started_at = COALESCE(t.started_at, v_now),
      lease_expires_at = v_now + make_interval(secs => v_lease_secs),
      updated_at = v_now
  FROM picked
  WHERE t.id = picked.id
  RETURNING t.*;
END $function$;

REVOKE ALL ON FUNCTION public.claim_agent_async_jobs(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_agent_async_jobs(integer, integer) TO postgres, service_role;

-- 6. Incluir purga de agent_async_jobs (>7 días) en maintenance_cleanup()
CREATE OR REPLACE FUNCTION public.maintenance_cleanup()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_count integer := 0;
  v_deleted jsonb := '{}'::jsonb;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
    BEGIN
      DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
      GET DIAGNOSTICS v_count = ROW_COUNT;
      v_deleted := v_deleted || jsonb_build_object('cron_job_run_details', v_count);
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || to_jsonb('cron_job_run_details: ' || SQLERRM);
    END;
  END IF;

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

  BEGIN
    DELETE FROM public.messaging_inbox_events
    WHERE ctid IN (
      SELECT ctid FROM public.messaging_inbox_events
      WHERE (status IN ('processed', 'ignored') AND received_at < now() - interval '14 days')
         OR received_at < now() - interval '30 days'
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
      WHERE started_at < now() - interval '30 days'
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
    DELETE FROM public.agent_async_jobs
    WHERE ctid IN (
      SELECT ctid FROM public.agent_async_jobs
      WHERE created_at < now() - interval '7 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('agent_async_jobs', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('agent_async_jobs: ' || SQLERRM);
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
END $function$;
