-- =============================================================================
-- BE-010A (ALTA): Incremento atômico de contadores de campanha (anti-lost-update)
-- Evita que dois ticks solapados do worker sobrescrevam total_enviados,
-- total_falhas e enviados_hoje via read-modify-write em memória.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.increment_campaign_counters(
  p_campaign_id uuid,
  p_company_id uuid,
  p_delta_enviados integer,
  p_delta_falhas integer,
  p_hoje_local date,
  p_proximo_envio_em timestamptz
)
RETURNS TABLE(total_enviados integer, total_falhas integer, enviados_hoje integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.campaign AS c
  SET
    total_enviados = COALESCE(c.total_enviados, 0) + GREATEST(0, COALESCE(p_delta_enviados, 0)),
    total_falhas = COALESCE(c.total_falhas, 0) + GREATEST(0, COALESCE(p_delta_falhas, 0)),
    enviados_hoje = CASE
      WHEN c.enviados_hoje_data IS DISTINCT FROM p_hoje_local
        THEN GREATEST(0, COALESCE(p_delta_enviados, 0))
      ELSE COALESCE(c.enviados_hoje, 0) + GREATEST(0, COALESCE(p_delta_enviados, 0))
    END,
    enviados_hoje_data = p_hoje_local,
    proximo_envio_em = p_proximo_envio_em
  WHERE c.id = p_campaign_id
    AND c.company_id = p_company_id
  RETURNING c.total_enviados, c.total_falhas, c.enviados_hoje;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_campaign_counters(uuid, uuid, integer, integer, date, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_campaign_counters(uuid, uuid, integer, integer, date, timestamptz) TO service_role;
