BEGIN;

-- 1. Recuperación segura de leases vencidos en debounce de IA (Punto 4)
ALTER TABLE public.ai_message_processing
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_ai_msg_proc_stale_lease
  ON public.ai_message_processing (lease_until)
  WHERE status = 'processing';

-- 2. Columna last_checked_at para rotación justa de watchdogs sin starvation (Punto 5)
ALTER TABLE public.whatsapp_instances
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_whatsapp_instances_last_checked
  ON public.whatsapp_instances (provider, last_checked_at ASC NULLS FIRST)
  WHERE status IN ('connected', 'connecting', 'disconnected');

-- 3. Fix definitivo de claim_content_target: sin firma duplicada, sin borradores y sin poison pills (Punto 4)
DROP FUNCTION IF EXISTS public.claim_content_target(text);

CREATE OR REPLACE FUNCTION public.claim_content_target(
  p_worker text,
  p_company_id uuid DEFAULT NULL,
  p_post_id uuid DEFAULT NULL
)
RETURNS SETOF public.content_post_targets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Marcar como failed_terminal los leased vencidos que ya agotaron max_attempts
  UPDATE public.content_post_targets t
  SET status = 'failed_terminal',
      lease_owner = NULL,
      lease_until = NULL,
      last_error = COALESCE(t.last_error, 'max_attempts_exceeded_after_lease_expiry'),
      updated_at = now()
  WHERE (p_company_id IS NULL OR t.company_id = p_company_id)
    AND (p_post_id IS NULL OR t.post_id = p_post_id)
    AND t.status = 'leased'
    AND t.lease_until < now()
    AND t.attempts >= COALESCE(t.max_attempts, 3);

  RETURN QUERY
  WITH candidate AS (
    SELECT t.id
    FROM public.content_post_targets t
    JOIN public.content_posts p ON p.id = t.post_id
    WHERE (p_company_id IS NULL OR t.company_id = p_company_id)
      AND (p_post_id IS NULL OR t.post_id = p_post_id)
      AND p.approval_state = 'approved'
      AND p.status NOT IN ('draft', 'cancelled')
      AND (p.scheduled_at IS NULL OR p.scheduled_at <= now())
      AND t.attempts < COALESCE(t.max_attempts, 3)
      AND (
        t.status IN ('pending', 'retry_wait')
        OR (t.status = 'processing' AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= now()))
        OR (t.status = 'leased' AND t.lease_until < now())
      )
      AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= now())
    ORDER BY COALESCE(p.scheduled_at, p.created_at) ASC, t.created_at ASC
    FOR UPDATE OF t SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.content_post_targets t
  SET status = 'leased',
      lease_owner = p_worker,
      lease_until = now() + interval '3 minutes',
      attempts = CASE
        WHEN t.status IN ('pending', 'retry_wait', 'leased') THEN t.attempts + 1
        ELSE t.attempts
      END,
      updated_at = now()
  FROM candidate c
  WHERE t.id = c.id
  RETURNING t.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_content_target(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_content_target(text, uuid, uuid) TO service_role;

-- 4. RPC atómico para ajuste administrativo de créditos (Punto 6)
CREATE OR REPLACE FUNCTION public.admin_grant_credits_atomic(
  _company_id uuid,
  _delta integer,
  _motivo text DEFAULT 'bonus_admin',
  _created_by uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_novo integer;
BEGIN
  UPDATE public.company
  SET creditos_saldo = GREATEST(0, COALESCE(creditos_saldo, 0) + _delta)
  WHERE id = _company_id
  RETURNING creditos_saldo INTO v_novo;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa não encontrada';
  END IF;

  INSERT INTO public.credit_ledger (company_id, delta, saldo_apos, motivo, created_by)
  VALUES (_company_id, _delta, v_novo, COALESCE(NULLIF(_motivo, ''), 'bonus_admin'), _created_by);

  RETURN v_novo;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_grant_credits_atomic(uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_credits_atomic(uuid, integer, text, uuid) TO service_role;

-- 5. Cerrar EXECUTE a authenticated en RPCs internos exclusivamente server-only
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname = ANY (ARRAY[
        'debit_ai_credits_atomic',
        'search_agent_knowledge_chunks',
        'grant_credits',
        'consume_ai_credit',
        'topup_plan_credits',
        'acquire_ai_pool_slot',
        'cooldown_ai_pool_key',
        'release_ai_pool_slot',
        'maintenance_cleanup',
        'meta_capi_reserve_event',
        'claim_scheduled_content_posts',
        'provision_company_atomic',
        'find_company_by_email',
        'read_email_batch',
        'enqueue_email',
        'delete_email',
        'move_to_dlq',
        'email_queue_dispatch'
      ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;

COMMIT;
NOTIFY pgrst, 'reload schema';
