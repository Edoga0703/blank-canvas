-- Migration: Campaigns & HSM Templates Hardening
-- Adds explicit HSM template linkage & variable mapping on campaign,
-- idempotent delivery/read tracking columns + uniqueness & opt-out indexes on campaign_target,
-- and preserves exact Meta media header format on message_hsm_template.

ALTER TABLE public.campaign
  ADD COLUMN IF NOT EXISTS hsm_template_id uuid REFERENCES public.message_hsm_template(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS hsm_variables jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.campaign_target
  ADD COLUMN IF NOT EXISTS whatsapp_message_id text,
  ADD COLUMN IF NOT EXISTS entregue_em timestamp with time zone,
  ADD COLUMN IF NOT EXISTS lido_em timestamp with time zone;

ALTER TABLE public.message_hsm_template
  ADD COLUMN IF NOT EXISTS header_format text;

-- Deduplicate any pre-existing duplicate targets before enforcing unique constraint
DELETE FROM public.campaign_target a
USING public.campaign_target b
WHERE a.campaign_id = b.campaign_id
  AND a.contato_numero = b.contato_numero
  AND a.ctid < b.ctid;

CREATE UNIQUE INDEX IF NOT EXISTS uq_campaign_target_campaign_numero
  ON public.campaign_target (campaign_id, contato_numero);

CREATE INDEX IF NOT EXISTS idx_campaign_target_company_numero
  ON public.campaign_target (company_id, contato_numero);

CREATE INDEX IF NOT EXISTS idx_campaign_target_wamid
  ON public.campaign_target (whatsapp_message_id)
  WHERE whatsapp_message_id IS NOT NULL;

-- Idempotent status tracking RPC called by webhook status handlers (service_role only).
-- Prevents double-counting when Meta retries delivered/read/failed webhooks.
CREATE OR REPLACE FUNCTION public.record_campaign_target_status(
  p_company_id uuid,
  p_wamid text,
  p_status text,
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.campaign_target%ROWTYPE;
  v_norm text := lower(coalesce(p_status, ''));
  v_inc_entregues integer := 0;
  v_inc_lidas integer := 0;
  v_inc_falhas integer := 0;
  v_now timestamp with time zone := now();
BEGIN
  IF p_company_id IS NULL OR p_wamid IS NULL OR btrim(p_wamid) = '' THEN
    RETURN false;
  END IF;

  SELECT *
  INTO v_target
  FROM public.campaign_target
  WHERE company_id = p_company_id
    AND whatsapp_message_id = p_wamid
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_norm = 'delivered' THEN
    IF v_target.entregue_em IS NULL THEN
      UPDATE public.campaign_target
      SET entregue_em = v_now
      WHERE id = v_target.id;
      v_inc_entregues := 1;
    END IF;
  ELSIF v_norm = 'read' THEN
    IF v_target.entregue_em IS NULL THEN
      v_inc_entregues := 1;
    END IF;
    IF v_target.lido_em IS NULL THEN
      v_inc_lidas := 1;
    END IF;
    IF v_inc_entregues > 0 OR v_inc_lidas > 0 THEN
      UPDATE public.campaign_target
      SET entregue_em = COALESCE(entregue_em, v_now),
          lido_em = COALESCE(lido_em, v_now)
      WHERE id = v_target.id;
    END IF;
  ELSIF v_norm = 'failed' THEN
    IF v_target.status = 'enviado'::public.campaign_target_status THEN
      UPDATE public.campaign_target
      SET status = 'falhou'::public.campaign_target_status,
          erro = COALESCE(NULLIF(btrim(p_error), ''), erro, 'Meta async delivery failed')
      WHERE id = v_target.id;
      v_inc_falhas := 1;
    END IF;
  END IF;

  IF v_inc_entregues > 0 OR v_inc_lidas > 0 OR v_inc_falhas > 0 THEN
    UPDATE public.campaign
    SET total_entregues = COALESCE(total_entregues, 0) + v_inc_entregues,
        total_lidas = COALESCE(total_lidas, 0) + v_inc_lidas,
        total_falhas = COALESCE(total_falhas, 0) + v_inc_falhas,
        updated_at = v_now
    WHERE id = v_target.campaign_id
      AND company_id = p_company_id;
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.record_campaign_target_status(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_campaign_target_status(uuid, text, text, text) TO service_role;
