-- ============================================================================
-- Migración Gemela #57 — RLS InitPlan en 7 tablas restantes + fillfactor/autovacuum
-- Fecha: 2026-12-24
--
-- Extiende la optimización InitPlan (#56) a las 7 tablas grandes restantes que
-- aún evaluaban has_company_access(company_id) / user_has_company(company_id)
-- fila por fila y tenían políticas duplicadas sobre {public}:
--   - contact_pause, notificacao, crm_card_stage_history, lead_evento,
--     chat_internal_notes, message_attachments, message_status_events.
-- Además configura fillfactor=80 en crm_cards/mensagens (mejora HOT updates)
-- y autovacuum al 2% en las 5 tablas de mayor escritura para 400+ líneas.
--
-- CERO DELETE sobre public.mensagens. CERO cambios en TuCuentaFácil.
-- ============================================================================

BEGIN;

-- 1. chat_internal_notes (preserva author_id = auth.uid() y rol owner/admin en DELETE)
DROP POLICY IF EXISTS chat_internal_notes_select ON public.chat_internal_notes;
CREATE POLICY chat_internal_notes_select
  ON public.chat_internal_notes
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
  );

DROP POLICY IF EXISTS chat_internal_notes_insert ON public.chat_internal_notes;
CREATE POLICY chat_internal_notes_insert
  ON public.chat_internal_notes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      (SELECT public.is_super_admin())
      OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])
    )
    AND author_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS chat_internal_notes_delete ON public.chat_internal_notes;
CREATE POLICY chat_internal_notes_delete
  ON public.chat_internal_notes
  FOR DELETE
  TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR (
      author_id = (SELECT auth.uid())
      AND company_id = ANY ((SELECT public.my_company_ids())::uuid[])
    )
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text])
  );

-- 2. contact_pause (elimina política duplicada en {public})
DROP POLICY IF EXISTS contact_pause_company_access ON public.contact_pause;
DROP POLICY IF EXISTS contact_pause_access ON public.contact_pause;
CREATE POLICY contact_pause_access
  ON public.contact_pause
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

-- 3. crm_card_stage_history (consolida 3 políticas superpuestas en 1 InitPlan)
DROP POLICY IF EXISTS crm_card_stage_history_company_access ON public.crm_card_stage_history;
DROP POLICY IF EXISTS "stage history por empresa (select)" ON public.crm_card_stage_history;
DROP POLICY IF EXISTS "stage history por empresa (insert)" ON public.crm_card_stage_history;
DROP POLICY IF EXISTS crm_card_stage_history_access ON public.crm_card_stage_history;
CREATE POLICY crm_card_stage_history_access
  ON public.crm_card_stage_history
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

-- 4. lead_evento (elimina política duplicada en {public})
DROP POLICY IF EXISTS lead_evento_company_access ON public.lead_evento;
DROP POLICY IF EXISTS lead_evento_access ON public.lead_evento;
CREATE POLICY lead_evento_access
  ON public.lead_evento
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

-- 5. message_attachments (reemplaza {public} fila-a-fila por {authenticated} InitPlan)
DROP POLICY IF EXISTS message_attachments_company_access ON public.message_attachments;
DROP POLICY IF EXISTS message_attachments_access ON public.message_attachments;
CREATE POLICY message_attachments_access
  ON public.message_attachments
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

-- 6. message_status_events (reemplaza {public} fila-a-fila por {authenticated} InitPlan)
DROP POLICY IF EXISTS message_status_events_company_access ON public.message_status_events;
DROP POLICY IF EXISTS message_status_events_access ON public.message_status_events;
CREATE POLICY message_status_events_access
  ON public.message_status_events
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

-- 7. notificacao (consolida 4 políticas superpuestas en 1 InitPlan preservando CRUD completo)
DROP POLICY IF EXISTS notificacao_company_access ON public.notificacao;
DROP POLICY IF EXISTS notificacao_select ON public.notificacao;
DROP POLICY IF EXISTS notificacao_update ON public.notificacao;
DROP POLICY IF EXISTS notificacao_delete ON public.notificacao;
DROP POLICY IF EXISTS notificacao_access ON public.notificacao;
CREATE POLICY notificacao_access
  ON public.notificacao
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

-- 8. Storage tuning (metadatos instantáneos, 0 bloqueo de datos):
--    fillfactor=80 en tablas con alta tasa de UPDATE + autovacuum agresivo (2%)
ALTER TABLE public.crm_cards SET (
  fillfactor = 80,
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.01,
  autovacuum_vacuum_threshold = 500
);

ALTER TABLE public.mensagens SET (
  fillfactor = 80,
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.01,
  autovacuum_vacuum_threshold = 500
);

ALTER TABLE public.messaging_inbox_events SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.01,
  autovacuum_vacuum_threshold = 500
);

ALTER TABLE public.automation_events SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.01,
  autovacuum_vacuum_threshold = 500
);

ALTER TABLE public.automation_inbound_fallback_jobs SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_analyze_scale_factor = 0.01,
  autovacuum_vacuum_threshold = 500
);

COMMIT;
