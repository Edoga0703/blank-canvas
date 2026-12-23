-- =============================================================================
-- SEC-034 (P2): Endurecer RLS em public.crm_venda
-- Substitui políticas FOR ALL permissivas por políticas granulares:
-- - SELECT / INSERT: qualquer membro ativo da empresa (ou super_admin)
-- - UPDATE / DELETE: somente owner_id, created_by, admin/owner da empresa ou super_admin
-- =============================================================================

ALTER TABLE public.crm_venda ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_venda_company_access ON public.crm_venda;
DROP POLICY IF EXISTS crm_venda_access ON public.crm_venda;
DROP POLICY IF EXISTS crm_venda_member_select ON public.crm_venda;
DROP POLICY IF EXISTS crm_venda_member_insert ON public.crm_venda;
DROP POLICY IF EXISTS crm_venda_owner_or_admin_update ON public.crm_venda;
DROP POLICY IF EXISTS crm_venda_owner_or_admin_delete ON public.crm_venda;

CREATE POLICY crm_venda_member_select
  ON public.crm_venda
  FOR SELECT
  TO authenticated
  USING (public.is_super_admin() OR public.has_company_access(company_id));

CREATE POLICY crm_venda_member_insert
  ON public.crm_venda
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin() OR public.has_company_access(company_id));

CREATE POLICY crm_venda_owner_or_admin_update
  ON public.crm_venda
  FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.has_company_access(company_id)
      AND (
        owner_id = auth.uid()
        OR created_by = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.company_user cu
          WHERE cu.company_id = crm_venda.company_id
            AND cu.user_id = auth.uid()
            AND cu.ativo = true
            AND cu.role::text IN ('owner', 'admin')
        )
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_access(company_id)
  );

CREATE POLICY crm_venda_owner_or_admin_delete
  ON public.crm_venda
  FOR DELETE
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.has_company_access(company_id)
      AND (
        owner_id = auth.uid()
        OR created_by = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.company_user cu
          WHERE cu.company_id = crm_venda.company_id
            AND cu.user_id = auth.uid()
            AND cu.ativo = true
            AND cu.role::text IN ('owner', 'admin')
        )
      )
    )
  );
