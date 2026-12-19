-- Migración #35: Corrige public.claim_content_target (error_message + tope 3),
-- endurece search_path y privilegios en RPCs de cola de contenido,
-- y crea índice compuesto en public.meta_content_comments (company_id, commented_at DESC).

-- 1. Fix M1: public.claim_content_target (elimina referencias a columnas inexistentes last_error/max_attempts)
CREATE OR REPLACE FUNCTION public.claim_content_target(
  p_worker text,
  p_company_id uuid DEFAULT NULL::uuid,
  p_post_id uuid DEFAULT NULL::uuid
)
RETURNS SETOF public.content_post_targets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
BEGIN
  -- Marcar como failed_terminal los leased vencidos que ya agotaron 3 intentos
  UPDATE public.content_post_targets t
  SET status = 'failed_terminal',
      lease_owner = NULL,
      lease_until = NULL,
      error_message = COALESCE(t.error_message, 'max_attempts_exceeded_after_lease_expiry'),
      updated_at = now()
  WHERE (p_company_id IS NULL OR t.company_id = p_company_id)
    AND (p_post_id IS NULL OR t.post_id = p_post_id)
    AND t.status = 'leased'
    AND t.lease_until < now()
    AND t.attempts >= 3;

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
      AND t.attempts < 3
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
$function$;

REVOKE ALL ON FUNCTION public.claim_content_target(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_content_target(text, uuid, uuid) TO service_role;

-- 2. Endurecimiento de public.claim_scheduled_content_posts(integer)
CREATE OR REPLACE FUNCTION public.claim_scheduled_content_posts(p_limit integer DEFAULT 10)
RETURNS SETOF public.content_posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  UPDATE public.content_posts
  SET status = 'publishing',
      updated_at = now()
  WHERE id IN (
    SELECT id
    FROM public.content_posts
    WHERE (status = 'scheduled' AND scheduled_at <= now())
       OR (status = 'publishing' AND updated_at < now() - interval '10 minutes')
    ORDER BY scheduled_at ASC NULLS LAST
    LIMIT GREATEST(1, LEAST(100, COALESCE(p_limit, 10)))
    FOR UPDATE SKIP LOCKED
  )
  RETURNING *;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_scheduled_content_posts(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_scheduled_content_posts(integer) TO service_role;

-- 3. Fix M6: índice compuesto para consultas recientes de comentarios por empresa
CREATE INDEX IF NOT EXISTS idx_meta_content_comments_company_recent
  ON public.meta_content_comments (company_id, commented_at DESC);
