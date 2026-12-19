-- Hotfix inbound-fallbacks: agrega purga automática de automation_inbound_fallback_jobs (>14 días, done/failed)
-- dentro de public.maintenance_cleanup() preservando todos los bloques existentes.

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

  RETURN jsonb_build_object('deleted', v_deleted, 'errors', v_errors);
END $function$;
