-- ============================================================================
-- Lote E3 (#24): Tabla dedicada public.chat_internal_notes + tipo 'mencao_nota'
-- en public.notificacao para @menciones internas en /app/conversas.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.chat_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  numero text NOT NULL,
  author_id uuid NOT NULL,
  author_name text,
  body text NOT NULL CHECK (char_length(btrim(body)) > 0 AND char_length(body) <= 4000),
  mentioned_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_internal_notes_thread
  ON public.chat_internal_notes (company_id, numero, created_at DESC);

-- Requerido para que Supabase Realtime entregue eventos DELETE con filter: company_id=eq.<id>
ALTER TABLE public.chat_internal_notes REPLICA IDENTITY FULL;

ALTER TABLE public.chat_internal_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_internal_notes_select ON public.chat_internal_notes;
CREATE POLICY chat_internal_notes_select ON public.chat_internal_notes
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.has_company_access(company_id));

DROP POLICY IF EXISTS chat_internal_notes_insert ON public.chat_internal_notes;
CREATE POLICY chat_internal_notes_insert ON public.chat_internal_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_super_admin() OR public.has_company_access(company_id))
    AND author_id = auth.uid()
  );

DROP POLICY IF EXISTS chat_internal_notes_delete ON public.chat_internal_notes;
CREATE POLICY chat_internal_notes_delete ON public.chat_internal_notes
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (author_id = auth.uid() AND public.has_company_access(company_id))
    OR public.has_company_role(company_id, ARRAY['owner'::text, 'admin'::text])
  );

GRANT SELECT, INSERT, DELETE ON public.chat_internal_notes TO authenticated;
GRANT ALL ON public.chat_internal_notes TO service_role;

-- Habilitar Realtime para sincronización instantánea entre compañeros en el mismo chat
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'chat_internal_notes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_internal_notes;
  END IF;
END $$;

-- Ampliar CHECK de public.notificacao para aceptar 'mencao_nota'
ALTER TABLE public.notificacao DROP CONSTRAINT IF EXISTS notificacao_tipo_check;
ALTER TABLE public.notificacao ADD CONSTRAINT notificacao_tipo_check CHECK (
  tipo = ANY (ARRAY[
    'geral'::text, 'lead_novo'::text, 'conexao_caiu'::text, 'campanha_finalizada'::text,
    'chamado_respondido'::text, 'agendamento_proximo'::text, 'comentario_meta'::text,
    'mencion_meta'::text, 'reacao_meta'::text, 'mencao_nota'::text
  ])
);
