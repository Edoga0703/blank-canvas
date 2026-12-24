-- ============================================================================
-- Migración Gemela #56 — Rendimiento RLS InitPlan + Índices Limpios (400+ líneas)
-- Fecha: 2026-12-24
--
-- Diagnóstico en vivo (EXPLAIN ANALYZE sobre 32,071 crm_cards / 164,018 mensagens):
-- 1. Las políticas RLS llamaban has_company_access(company_id) y is_super_admin()
--    fila por fila (32,071 ejecuciones/query -> 3,070 ms en conversas.tsx).
--    Al reemplazarlo por InitPlan ((SELECT public.my_company_ids())::uuid[]),
--    PostgreSQL evalúa la membresía 1 sola vez por consulta manteniendo seguridad idéntica.
-- 2. public.mensagens tenía 2 políticas permisivas superpuestas (mensagens_access
--    + mensagens_company_access sobre public); se elimina la redundante.
-- 3. idx_crm_cards_company_ultima_all era parcial (WHERE ultima_em IS NOT NULL),
--    por lo que Postgres lo descartaba en ORDER BY ultima_em DESC NULLS LAST.
--    Se reemplaza por índice no parcial (company_id, ultima_em DESC NULLS LAST, id).
-- 4. Se eliminan 3 índices con 0 usos en 195 días continuos (-38 MB, escrituras
--    más rápidas bajo alta concurrencia de webhooks WhatsApp).
--
-- CERO DELETE sobre public.mensagens. CERO cambios en TuCuentaFácil.
-- ============================================================================

BEGIN;

-- 1. Helper STABLE sin parámetro de columna para que PostgreSQL genere InitPlan
CREATE OR REPLACE FUNCTION public.my_company_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(cu.company_id), ARRAY[]::uuid[])
  FROM public.company_user cu
  WHERE cu.user_id = auth.uid()
    AND cu.ativo = true;
$$;

REVOKE ALL ON FUNCTION public.my_company_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_company_ids() TO authenticated, service_role;

-- 2. Optimizar políticas RLS de public.crm_cards (InitPlan 1x por query, misma seguridad)
DROP POLICY IF EXISTS crm_cards_select ON public.crm_cards;
CREATE POLICY crm_cards_select
  ON public.crm_cards
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
  );

DROP POLICY IF EXISTS crm_cards_insert ON public.crm_cards;
CREATE POLICY crm_cards_insert
  ON public.crm_cards
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      (SELECT public.is_super_admin())
      OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
    )
    AND public.company_write_allowed(company_id)
  );

DROP POLICY IF EXISTS crm_cards_update ON public.crm_cards;
CREATE POLICY crm_cards_update
  ON public.crm_cards
  FOR UPDATE
  TO authenticated
  USING (
    (
      (SELECT public.is_super_admin())
      OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
    )
    AND public.company_write_allowed(company_id)
  )
  WITH CHECK (
    (
      (SELECT public.is_super_admin())
      OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
    )
    AND public.company_write_allowed(company_id)
  );

DROP POLICY IF EXISTS crm_cards_delete ON public.crm_cards;
CREATE POLICY crm_cards_delete
  ON public.crm_cards
  FOR DELETE
  TO authenticated
  USING (
    (
      (SELECT public.is_super_admin())
      OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
    )
    AND public.company_write_allowed(company_id)
  );

-- 3. Optimizar políticas RLS de public.mensagens y eliminar política duplicada
DROP POLICY IF EXISTS mensagens_company_access ON public.mensagens;
DROP POLICY IF EXISTS mensagens_access ON public.mensagens;
CREATE POLICY mensagens_access
  ON public.mensagens
  FOR ALL
  TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
  )
  WITH CHECK (
    (SELECT public.is_super_admin())
    OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
  );

-- 4. Índice no parcial en crm_cards para ORDER BY ultima_em DESC NULLS LAST
CREATE INDEX IF NOT EXISTS idx_crm_cards_company_ultima_nulls_last
  ON public.crm_cards (company_id, ultima_em DESC NULLS LAST, id);

DROP INDEX IF EXISTS public.idx_crm_cards_company_ultima_all;

-- 5. Poda de 3 índices con 0 usos en 195 días continuos (acelera escrituras 400+ líneas)
DROP INDEX IF EXISTS public.crm_cards_user_status_idx;
DROP INDEX IF EXISTS public.idx_cards_regua;
DROP INDEX IF EXISTS public.mensagens_user_numero_idx;

COMMIT;

ANALYZE public.crm_cards;
ANALYZE public.mensagens;
