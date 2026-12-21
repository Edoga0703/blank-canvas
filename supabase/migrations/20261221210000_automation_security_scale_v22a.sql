-- ============================================================================
-- V22A: Seguridad RLS, Secretos Cifrados, Cola Justa, Índice de Triggers y Rollup Diario
-- ============================================================================

-- 1. Endurecer RLS en tablas de automatizaciones
-- Todo acceso de la app pasa por server functions (supabaseAdmin + assertAutomationEditor).
-- Cerrar lectura/escritura directa desde cliente a miembros sin rol y bloquear tablas internas.

DROP POLICY IF EXISTS automation_workflows_company_policy ON public.automation_workflows;
CREATE POLICY automation_workflows_editors_policy ON public.automation_workflows
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

DROP POLICY IF EXISTS automation_versions_company_select ON public.automation_workflow_versions;
CREATE POLICY automation_versions_editors_select ON public.automation_workflow_versions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

DROP POLICY IF EXISTS automation_webhook_endpoints_company_policy ON public.automation_webhook_endpoints;
CREATE POLICY automation_webhook_endpoints_editors_policy ON public.automation_webhook_endpoints
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text, 'super_admin'::text, 'gestor'::text])
  );

DROP POLICY IF EXISTS automation_executions_company_policy ON public.automation_executions;
CREATE POLICY automation_executions_deny_client ON public.automation_executions
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS automation_step_runs_company_policy ON public.automation_step_runs;
CREATE POLICY automation_step_runs_deny_client ON public.automation_step_runs
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS automation_conv_ctrl_company_policy ON public.automation_conversation_control;
CREATE POLICY automation_conv_ctrl_deny_client ON public.automation_conversation_control
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

-- 2. Tabla de secretos cifrados fuera del JSONB graph
CREATE TABLE IF NOT EXISTS public.automation_secrets (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  name text NOT NULL,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  key_version integer DEFAULT 1 NOT NULL,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT automation_secrets_company_name_uniq UNIQUE (company_id, name),
  CONSTRAINT automation_secrets_name_format CHECK (name ~ '^[A-Z0-9_]{2,64}$')
);

ALTER TABLE public.automation_secrets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS automation_secrets_deny_client ON public.automation_secrets;
CREATE POLICY automation_secrets_deny_client ON public.automation_secrets
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

-- 3. Índice materializado de triggers para dispatch en O(1)
CREATE TABLE IF NOT EXISTS public.automation_trigger_index (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES public.automation_workflow_versions(id) ON DELETE CASCADE,
  trigger_type text NOT NULL,
  channel text,
  instance_id uuid,
  priority integer DEFAULT 100 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_automation_trigger_index_lookup
  ON public.automation_trigger_index (company_id, trigger_type, priority ASC);
CREATE INDEX IF NOT EXISTS idx_automation_trigger_index_workflow
  ON public.automation_trigger_index (workflow_id);

ALTER TABLE public.automation_trigger_index ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS automation_trigger_index_deny_client ON public.automation_trigger_index;
CREATE POLICY automation_trigger_index_deny_client ON public.automation_trigger_index
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

-- 4. Agregados diarios por nodo (supera la retención de 30 días de step_runs)
CREATE TABLE IF NOT EXISTS public.automation_node_daily_stats (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  version_id uuid,
  node_id text NOT NULL,
  selected_port text DEFAULT '__none__' NOT NULL,
  day date NOT NULL,
  entered_count integer DEFAULT 0 NOT NULL,
  succeeded_count integer DEFAULT 0 NOT NULL,
  failed_count integer DEFAULT 0 NOT NULL,
  waiting_count integer DEFAULT 0 NOT NULL,
  avg_duration_ms integer DEFAULT 0 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT automation_node_daily_stats_uniq UNIQUE (company_id, workflow_id, node_id, selected_port, day)
);

CREATE INDEX IF NOT EXISTS idx_automation_node_daily_stats_wf_day
  ON public.automation_node_daily_stats (company_id, workflow_id, day DESC);

ALTER TABLE public.automation_node_daily_stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS automation_node_daily_stats_deny_client ON public.automation_node_daily_stats;
CREATE POLICY automation_node_daily_stats_deny_client ON public.automation_node_daily_stats
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.rollup_automation_node_daily_stats(p_day date DEFAULT (CURRENT_DATE - 1))
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_rows integer := 0;
BEGIN
  INSERT INTO public.automation_node_daily_stats (
    company_id, workflow_id, version_id, node_id, selected_port, day,
    entered_count, succeeded_count, failed_count, waiting_count, avg_duration_ms, updated_at
  )
  SELECT
    sr.company_id,
    ex.workflow_id,
    MAX(ex.version_id::text)::uuid AS version_id,
    sr.node_id,
    COALESCE(NULLIF(sr.selected_port, ''), '__none__') AS selected_port,
    p_day AS day,
    COUNT(*)::integer AS entered_count,
    COUNT(*) FILTER (WHERE sr.status = 'succeeded')::integer AS succeeded_count,
    COUNT(*) FILTER (WHERE sr.status = 'failed')::integer AS failed_count,
    COUNT(*) FILTER (WHERE sr.status = 'waiting')::integer AS waiting_count,
    COALESCE(ROUND(AVG(sr.duration_ms))::integer, 0) AS avg_duration_ms,
    now()
  FROM public.automation_step_runs sr
  JOIN public.automation_executions ex ON ex.id = sr.execution_id
  WHERE sr.started_at >= p_day::timestamptz
    AND sr.started_at < (p_day + 1)::timestamptz
  GROUP BY sr.company_id, ex.workflow_id, sr.node_id, COALESCE(NULLIF(sr.selected_port, ''), '__none__')
  ON CONFLICT (company_id, workflow_id, node_id, selected_port, day)
  DO UPDATE SET
    entered_count = EXCLUDED.entered_count,
    succeeded_count = EXCLUDED.succeeded_count,
    failed_count = EXCLUDED.failed_count,
    waiting_count = EXCLUDED.waiting_count,
    avg_duration_ms = EXCLUDED.avg_duration_ms,
    updated_at = now();

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;

-- 5. RPC Cola Justa por Tenant (Fair Queue para 400+ empresas)
CREATE OR REPLACE FUNCTION public.claim_automation_jobs_fair(
  p_worker text,
  p_limit integer DEFAULT 20,
  p_max_per_company integer DEFAULT 3,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF public.automation_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_now timestamptz := now();
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 20), 50));
  v_per_company integer := GREATEST(1, LEAST(COALESCE(p_max_per_company, 3), 10));
  v_lease integer := GREATEST(15, LEAST(COALESCE(p_lease_seconds, 60), 300));
BEGIN
  RETURN QUERY
  WITH ranked AS (
    SELECT
      j.id,
      ROW_NUMBER() OVER (
        PARTITION BY j.company_id
        ORDER BY j.run_after ASC, j.created_at ASC
      ) AS tenant_rank,
      j.run_after,
      j.created_at
    FROM public.automation_jobs j
    WHERE (
      j.status = 'pending'
      OR (j.status = 'leased' AND j.lease_until < v_now)
    )
    AND j.run_after <= v_now
  ),
  picked AS (
    SELECT j.id
    FROM public.automation_jobs j
    JOIN ranked r ON r.id = j.id
    WHERE r.tenant_rank <= v_per_company
    ORDER BY r.tenant_rank ASC, r.run_after ASC, r.created_at ASC
    LIMIT v_limit
    FOR UPDATE OF j SKIP LOCKED
  )
  UPDATE public.automation_jobs t
  SET
    status = 'leased',
    lease_owner = p_worker,
    lease_until = v_now + make_interval(secs => v_lease),
    attempts = COALESCE(t.attempts, 0) + 1
  FROM picked
  WHERE t.id = picked.id
  RETURNING t.*;
END;
$$;
