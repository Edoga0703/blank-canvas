-- ============================================================================
-- Lote S1 (P0): Blindaje RLS Live — Eliminación de políticas legacy permisivas,
-- protección de columnas de billing en company y aislamiento multi-tenant en team_profiles.
-- ============================================================================

-- 1. Eliminar políticas legacy permisivas (FOR ALL / USING true) que anulan políticas estrictas
DROP POLICY IF EXISTS department_member_read ON public.department_member;
DROP POLICY IF EXISTS subscription_company_access ON public.subscription;
DROP POLICY IF EXISTS company_update ON public.company;
DROP POLICY IF EXISTS company_user_delete ON public.company_user;
DROP POLICY IF EXISTS credit_ledger_access ON public.credit_ledger;
DROP POLICY IF EXISTS whatsapp_instances_company_access ON public.whatsapp_instances;
DROP POLICY IF EXISTS google_integration_company_access ON public.google_integration;
DROP POLICY IF EXISTS company_role_company_access ON public.company_role;
DROP POLICY IF EXISTS company_plugin_company_access ON public.company_plugin;
DROP POLICY IF EXISTS crm_stage_company_access ON public.crm_stage;
DROP POLICY IF EXISTS crm_cards_company_access ON public.crm_cards;
DROP POLICY IF EXISTS company_user_pipeline_company_access ON public.company_user_pipeline;
DROP POLICY IF EXISTS plugin_read ON public.plugin;

-- 2. Garantizar que super_admin y owner/admin conservan gestión legítima tras quitar las legacy
-- 2a. company: permitir también super_admin en UPDATE
DROP POLICY IF EXISTS company_admin_update ON public.company;
CREATE POLICY company_admin_update ON public.company
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR public.user_company_role(id) = ANY (ARRAY['owner'::public.tenant_role, 'admin'::public.tenant_role])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.user_company_role(id) = ANY (ARRAY['owner'::public.tenant_role, 'admin'::public.tenant_role])
  );

-- 2b. company_user: permitir DELETE a super_admin (owner/admin ya cubiertos por company_user_admin_write)
DROP POLICY IF EXISTS company_user_super_admin_delete ON public.company_user;
CREATE POLICY company_user_super_admin_delete ON public.company_user
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- 2c. company_user_pipeline: escritura solo owner/admin/super_admin (SELECT ya cubierto por "members read company pipeline access")
DROP POLICY IF EXISTS company_user_pipeline_admin_write ON public.company_user_pipeline;
CREATE POLICY company_user_pipeline_admin_write ON public.company_user_pipeline
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text])
  );

-- 3. Trigger defensivo en public.company: impedir que roles no-service_role alteren columnas de billing/bloqueo
CREATE OR REPLACE FUNCTION public.guard_company_billing_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
BEGIN
  -- Permitir service_role, conexiones directas de superusuario/postgres o super_admin autenticado
  IF jwt_role IN ('', 'service_role') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.creditos_saldo IS DISTINCT FROM OLD.creditos_saldo
     OR NEW.status_cobranca IS DISTINCT FROM OLD.status_cobranca
     OR NEW.trial_ate IS DISTINCT FROM OLD.trial_ate
     OR NEW.admin_bloqueado IS DISTINCT FROM OLD.admin_bloqueado THEN
    RAISE EXCEPTION 'Alteração de campos de cobrança/créditos permitida apenas via servidor.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_company_billing_columns ON public.company;
CREATE TRIGGER trg_guard_company_billing_columns
  BEFORE UPDATE ON public.company
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_company_billing_columns();

-- 4. Vista team_profiles: filtrar estrictamente por miembros de la misma empresa
-- (evita fuga cross-tenant SIN romper la lectura de nombres de compañeros por atendentes en /app/conversas y /app/crm)
CREATE OR REPLACE VIEW public.team_profiles AS
SELECT
  p.user_id,
  p.nome,
  p.avatar_url
FROM public.profiles p
WHERE
  public.is_super_admin()
  OR p.user_id = auth.uid()
  OR EXISTS (
    SELECT 1
    FROM public.company_user me
    JOIN public.company_user target ON target.company_id = me.company_id
    WHERE me.user_id = auth.uid()
      AND me.ativo = true
      AND target.user_id = p.user_id
  );
