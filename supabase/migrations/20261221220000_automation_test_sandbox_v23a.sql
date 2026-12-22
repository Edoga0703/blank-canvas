-- ============================================================================
-- V23A: Sandbox de Pruebas Gobernado (is_test, números autorizados y cuota anti-spam)
-- ============================================================================

-- 1. Marcar ejecuciones de prueba para excluirlas de métricas de producción
ALTER TABLE public.automation_executions
  ADD COLUMN IF NOT EXISTS is_test boolean DEFAULT false NOT NULL;

CREATE INDEX IF NOT EXISTS idx_automation_executions_company_is_test
  ON public.automation_executions (company_id, workflow_id, is_test, created_at DESC);

-- 2. Lista blanca de números autorizados para "Probar en mi número" por empresa
CREATE TABLE IF NOT EXISTS public.automation_test_numbers (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  phone text NOT NULL,
  label text,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT automation_test_numbers_company_phone_uniq UNIQUE (company_id, phone),
  CONSTRAINT automation_test_numbers_phone_format CHECK (phone ~ '^[0-9]{10,15}$')
);

ALTER TABLE public.automation_test_numbers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS automation_test_numbers_deny_client ON public.automation_test_numbers;
CREATE POLICY automation_test_numbers_deny_client ON public.automation_test_numbers
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

-- 3. Registro de envíos de prueba para límite anti-spam (máx. 10 pruebas/hora por empresa)
CREATE TABLE IF NOT EXISTS public.automation_test_dispatch_log (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  phone text NOT NULL,
  messages_sent integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_automation_test_dispatch_company_time
  ON public.automation_test_dispatch_log (company_id, created_at DESC);

ALTER TABLE public.automation_test_dispatch_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS automation_test_dispatch_log_deny_client ON public.automation_test_dispatch_log;
CREATE POLICY automation_test_dispatch_log_deny_client ON public.automation_test_dispatch_log
  AS RESTRICTIVE TO authenticated, anon USING (false) WITH CHECK (false);

-- 4. Excluir is_test = true del rollup diario de analítica por nodo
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
  WHERE COALESCE(ex.is_test, false) = false
    AND sr.started_at >= p_day::timestamptz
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
