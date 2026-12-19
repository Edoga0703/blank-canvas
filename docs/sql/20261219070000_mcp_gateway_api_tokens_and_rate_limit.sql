-- Migración #34: Gateway MCP Propio + API REST (Fase 1)
-- Evoluciona public.api_token (token_hash SHA-256, scopes, rpm_limit, expires_at, 1 activo/empresa),
-- crea public.api_token_rate_buckets + RPC atómico consume_api_token_rate_limit,
-- y agrega purga de buckets (>2 h) en public.maintenance_cleanup().

-- 1. Evolución retrocompatible de public.api_token
ALTER TABLE public.api_token
  ADD COLUMN IF NOT EXISTS token_hash text,
  ADD COLUMN IF NOT EXISTS token_prefix text,
  ADD COLUMN IF NOT EXISTS scopes text[] NOT NULL DEFAULT ARRAY[
    'agents:read','agents:write','agents:test','agents:publish',
    'catalog:read','catalog:write',
    'chats:read','chats:write','chats:send',
    'crm:read','crm:write'
  ]::text[],
  ADD COLUMN IF NOT EXISTS rpm_limit integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

ALTER TABLE public.api_token
  ALTER COLUMN token DROP NOT NULL;

ALTER TABLE public.api_token
  ALTER COLUMN token DROP DEFAULT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_api_token_hash_unique
  ON public.api_token (token_hash)
  WHERE token_hash IS NOT NULL;

-- Revoca solo duplicados históricos antiguos si existieran, dejando activo el más reciente por empresa.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY company_id ORDER BY created_at DESC, id DESC) AS rn
  FROM public.api_token
  WHERE revogado = false
)
UPDATE public.api_token t
SET revogado = true, updated_at = now()
FROM ranked r
WHERE t.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_api_token_one_active_per_company
  ON public.api_token (company_id)
  WHERE revogado = false;

-- 2. Rate limit atómico en PostgreSQL (sin Redis)
CREATE TABLE IF NOT EXISTS public.api_token_rate_buckets (
  token_id uuid NOT NULL REFERENCES public.api_token(id) ON DELETE CASCADE,
  bucket_minute timestamptz NOT NULL,
  bucket_kind text NOT NULL CHECK (bucket_kind IN ('general', 'ai_test')),
  req_count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (token_id, bucket_minute, bucket_kind)
);

CREATE INDEX IF NOT EXISTS idx_api_token_rate_buckets_minute
  ON public.api_token_rate_buckets (bucket_minute);

ALTER TABLE public.api_token_rate_buckets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.api_token_rate_buckets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.api_token_rate_buckets TO service_role;

CREATE OR REPLACE FUNCTION public.consume_api_token_rate_limit(
  p_token_id uuid,
  p_kind text DEFAULT 'general',
  p_limit integer DEFAULT 60
)
RETURNS TABLE(
  allowed boolean,
  current_count integer,
  limit_value integer,
  retry_after_seconds integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  v_kind text;
  v_limit integer;
  v_bucket timestamptz;
  v_count integer;
  v_retry integer;
BEGIN
  v_kind := CASE WHEN p_kind = 'ai_test' THEN 'ai_test' ELSE 'general' END;
  v_limit := GREATEST(1, LEAST(10000, COALESCE(p_limit, 60)));
  v_bucket := date_trunc('minute', now());

  INSERT INTO public.api_token_rate_buckets (token_id, bucket_minute, bucket_kind, req_count)
  VALUES (p_token_id, v_bucket, v_kind, 1)
  ON CONFLICT (token_id, bucket_minute, bucket_kind)
  DO UPDATE SET req_count = public.api_token_rate_buckets.req_count + 1
  RETURNING public.api_token_rate_buckets.req_count INTO v_count;

  v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM ((v_bucket + interval '1 minute') - now())))::integer);

  RETURN QUERY SELECT
    (v_count <= v_limit),
    v_count,
    v_limit,
    CASE WHEN v_count <= v_limit THEN 0 ELSE v_retry END;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_api_token_rate_limit(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_token_rate_limit(uuid, text, integer) TO service_role;

-- 3. Purga automática de api_token_rate_buckets (>2 h) dentro de public.maintenance_cleanup()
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
    DELETE FROM public.automation_inbound_fallback_jobs
    WHERE ctid IN (
      SELECT ctid FROM public.automation_inbound_fallback_jobs
      WHERE status IN ('done', 'failed')
        AND created_at < now() - interval '14 days'
      LIMIT 5000
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('automation_inbound_fallback_jobs', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('automation_inbound_fallback_jobs: ' || SQLERRM);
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

  BEGIN
    DELETE FROM public.api_token_rate_buckets
    WHERE bucket_minute < now() - interval '2 hours';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('api_token_rate_buckets', v_count);
  EXCEPTION WHEN OTHERS THEN
    v_errors := v_errors || to_jsonb('api_token_rate_buckets: ' || SQLERRM);
  END;

  RETURN jsonb_build_object('deleted', v_deleted, 'errors', v_errors);
END $function$;
