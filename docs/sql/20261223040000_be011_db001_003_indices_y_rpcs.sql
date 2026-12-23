-- =============================================================================
-- BE-011 / DB-001..003 / SEC-003 / SEC-015 (par gemelo #51):
-- 1) DB-001: Índice em public.lead_evento (company_id, tipo, created_at DESC)
-- 2) DB-002 + SEC-003: Índice em public.inbound_webhook (token) + RPC atômica
--    increment_inbound_webhook_hits(uuid) restrita a service_role
-- 3) DB-003: Índices em public.department_member (department_id) e
--    public.company_tag (company_id, lower(btrim(nome)))
-- 4) SEC-015: Endurecer RLS em public.integracao_chave (somente admin/owner
--    da empresa ou super_admin)
-- Nota: DB-004 descartado (mensagens_company_created_idx já existe em produção).
-- =============================================================================

-- 1) DB-001
CREATE INDEX IF NOT EXISTS idx_lead_evento_company_tipo_created
  ON public.lead_evento (company_id, tipo, created_at DESC);

-- 2) DB-002 + SEC-003
CREATE INDEX IF NOT EXISTS idx_inbound_webhook_token
  ON public.inbound_webhook (token);

CREATE OR REPLACE FUNCTION public.increment_inbound_webhook_hits(p_webhook_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.inbound_webhook
  SET
    total_recebidos = COALESCE(total_recebidos, 0) + 1,
    ultimo_evento_em = now()
  WHERE id = p_webhook_id;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_inbound_webhook_hits(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_inbound_webhook_hits(uuid) TO service_role;

-- 3) DB-003
CREATE INDEX IF NOT EXISTS idx_department_member_department_id
  ON public.department_member (department_id);

CREATE INDEX IF NOT EXISTS idx_company_tag_company_nome_norm
  ON public.company_tag (company_id, lower(btrim(nome)));

-- 4) SEC-015: RLS restrita a admins/owners em public.integracao_chave
ALTER TABLE public.integracao_chave ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS integracao_chave_company_access ON public.integracao_chave;
DROP POLICY IF EXISTS integracao_chave_access ON public.integracao_chave;
DROP POLICY IF EXISTS integracao_chave_admin_all ON public.integracao_chave;

CREATE POLICY integracao_chave_admin_all
  ON public.integracao_chave
  FOR ALL
  TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.company_user cu
      WHERE cu.company_id = integracao_chave.company_id
        AND cu.user_id = auth.uid()
        AND cu.ativo = true
        AND cu.role::text IN ('owner', 'admin')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.company_user cu
      WHERE cu.company_id = integracao_chave.company_id
        AND cu.user_id = auth.uid()
        AND cu.ativo = true
        AND cu.role::text IN ('owner', 'admin')
    )
  );
