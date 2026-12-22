-- ============================================================================
-- Migración #45: Seguridad API/Tokens, RLS granular (patrón V22A) y retiro atómico de parceiros
-- ============================================================================

-- 1. Revocar lectura directa de la columna plaintext api_token.token desde cliente (anon/authenticated)
REVOKE SELECT (token) ON public.api_token FROM anon, authenticated;

-- 2. Endurecer RLS en public.api_token (solo owner/admin/super_admin pueden gestionar tokens)
ALTER TABLE public.api_token ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS api_token_company_policy ON public.api_token;
DROP POLICY IF EXISTS "api_token_company_all" ON public.api_token;
DROP POLICY IF EXISTS api_token_admins_policy ON public.api_token;
CREATE POLICY api_token_admins_policy ON public.api_token
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text])
  );

-- 3. Endurecer RLS de escritura en public.webhook_endpoint (solo owner/admin/super_admin/gestor)
ALTER TABLE public.webhook_endpoint ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS webhook_endpoint_company_policy ON public.webhook_endpoint;
DROP POLICY IF EXISTS webhook_endpoint_editors_policy ON public.webhook_endpoint;
CREATE POLICY webhook_endpoint_editors_policy ON public.webhook_endpoint
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

-- 4. Endurecer RLS en public.campaign (lectura para miembros, escritura solo owner/admin/super_admin/gestor)
ALTER TABLE public.campaign ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS campaign_editors_write_policy ON public.campaign;
CREATE POLICY campaign_editors_write_policy ON public.campaign
  AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

DROP POLICY IF EXISTS campaign_editors_update_policy ON public.campaign;
CREATE POLICY campaign_editors_update_policy ON public.campaign
  AS RESTRICTIVE
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

DROP POLICY IF EXISTS campaign_editors_delete_policy ON public.campaign;
CREATE POLICY campaign_editors_delete_policy ON public.campaign
  AS RESTRICTIVE
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

-- 5. RPC atómica para solicitud de retiro de parceiros (bloquea doble gasto concurrente con FOR UPDATE)
CREATE OR REPLACE FUNCTION public.request_partner_withdrawal_atomic(
  p_user_id uuid,
  p_amount_cents bigint,
  p_min_withdraw_cents bigint DEFAULT 5000
)
RETURNS TABLE (
  saque_id uuid,
  novo_saldo_cents bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_partner_id uuid;
  v_saldo bigint;
  v_saque_id uuid;
BEGIN
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Valor de saque inválido.';
  END IF;

  IF p_amount_cents < COALESCE(p_min_withdraw_cents, 5000) THEN
    RAISE EXCEPTION 'Valor abaixo do mínimo permitido para saque.';
  END IF;

  -- Lock exclusivo sobre la fila del parceiro para serializar solicitudes concurrentes
  SELECT p.id, COALESCE(p.saldo_atual_cents, 0)
    INTO v_partner_id, v_saldo
    FROM public.parceiro p
   WHERE p.user_id = p_user_id
   FOR UPDATE;

  IF v_partner_id IS NULL THEN
    RAISE EXCEPTION 'Parceiro não encontrado.';
  END IF;

  IF v_saldo < p_amount_cents THEN
    RAISE EXCEPTION 'Saldo insuficiente.';
  END IF;

  UPDATE public.parceiro
     SET saldo_atual_cents = v_saldo - p_amount_cents
   WHERE id = v_partner_id;

  INSERT INTO public.parceiro_saque (parceiro_id, valor_cents, status)
  VALUES (v_partner_id, p_amount_cents, 'pendente')
  RETURNING id INTO v_saque_id;

  RETURN QUERY SELECT v_saque_id, (v_saldo - p_amount_cents);
END;
$$;

REVOKE ALL ON FUNCTION public.request_partner_withdrawal_atomic(uuid, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_partner_withdrawal_atomic(uuid, bigint, bigint) TO service_role;
