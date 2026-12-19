-- Semáforo global por prioridad (Verde=1, Amarillo=2, Rojo=3) y leases extendidos hasta 600s
-- Compatible con llamadas legacy de 4 parámetros gracias a DEFAULT 2 en p_priority.

DROP FUNCTION IF EXISTS public.acquire_ai_pool_slot(text, text, integer, uuid[]);

CREATE OR REPLACE FUNCTION public.acquire_ai_pool_slot(
  p_provider text,
  p_holder_id text,
  p_lease_seconds integer DEFAULT 360,
  p_exclude_key_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_priority integer DEFAULT 2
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
  -- Limpiar leases vencidos del proveedor
  DELETE FROM public.ai_key_leases l
  USING public.ai_provider_keys k
  WHERE l.key_id = k.id AND k.provider = p_provider AND l.expires_at <= v_now;

  -- Semáforo de 3 carriles por clave:
  --   Verde    (p_priority <= 1): Chat en vivo / Probar Agente -> usa hasta k.max_concurrency (ej. 3/3)
  --   Amarillo (p_priority = 2) : Copilot / Entrenador / Tools -> deja 1 carril libre para Verde (ej. 2/3)
  --   Rojo     (p_priority >= 3): Análisis CRM segundo plano   -> solo entra si la clave está libre (0/3 -> 1)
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

  INSERT INTO public.ai_key_leases (key_id, holder_id, expires_at)
  VALUES (v_key.id, p_holder_id, v_now + make_interval(secs => GREATEST(10, LEAST(p_lease_seconds, 600))))
  RETURNING id INTO v_lease_id;

  UPDATE public.ai_provider_keys
  SET last_used_at = v_now, total_requests = total_requests + 1, updated_at = v_now
  WHERE id = v_key.id;

  RETURN QUERY SELECT v_lease_id, v_key.id, v_key.alias, v_key.api_key;
END $function$;

REVOKE ALL ON FUNCTION public.acquire_ai_pool_slot(text, text, integer, uuid[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_ai_pool_slot(text, text, integer, uuid[], integer) TO postgres, service_role;
