-- ============================================================================
-- Migracion Gemela #59 — RPC public.inbox_folder_and_channel_counts
-- Calcula en 1 sola pasada sobre crm_cards los totales exactos de carpetas
-- (todas, nao_lidas, minhas, equipe, sem_responsavel, arquivadas) y canales
-- (todos, whatsapp, instagram, messenger, telegram), reemplazando multiples
-- consultas COUNT(*) separadas y evitando discrepancias entre carpetas y chips.
-- Aditiva 100%: CERO cambios sobre tablas existentes, CERO public.mensagens.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.inbox_folder_and_channel_counts(
  _company_id uuid,
  _user_id uuid,
  _can_view_all boolean DEFAULT true,
  _is_operational boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT
      c.owner_id,
      c.ultima_direcao,
      c.transfer_status,
      c.transfer_para_user_id,
      c.archived_at,
      CASE
        WHEN lower(coalesce(c.canal_chat, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp', '') THEN 'whatsapp'
        WHEN lower(coalesce(c.canal_chat, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
        WHEN lower(coalesce(c.canal_chat, '')) IN ('meta_messenger', 'messenger', 'facebook') THEN 'messenger'
        WHEN lower(coalesce(c.canal_chat, '')) = 'telegram' THEN 'telegram'
        ELSE 'whatsapp'
      END AS ch
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
      AND c.ultima_em IS NOT NULL
      AND coalesce(c.numero, '') NOT LIKE '%@g.us%'
      AND (
        _can_view_all
        OR (
          CASE
            WHEN _is_operational THEN
              c.owner_id = _user_id
              OR (c.transfer_status = 'pendente' AND c.transfer_para_user_id = _user_id)
            ELSE
              c.owner_id IS NULL
              OR c.owner_id = _user_id
              OR (c.transfer_status = 'pendente' AND c.transfer_para_user_id = _user_id)
          END
        )
      )
  )
  SELECT jsonb_build_object(
    'folders', jsonb_build_object(
      'todas', count(*) FILTER (WHERE archived_at IS NULL)::int,
      'nao_lidas', count(*) FILTER (WHERE archived_at IS NULL AND ultima_direcao = 'entrada')::int,
      'minhas', count(*) FILTER (
        WHERE archived_at IS NULL
          AND (owner_id = _user_id OR (transfer_status = 'pendente' AND transfer_para_user_id = _user_id))
      )::int,
      'equipe', count(*) FILTER (WHERE archived_at IS NULL AND owner_id IS NOT NULL AND owner_id <> _user_id)::int,
      'sem_responsavel', count(*) FILTER (WHERE archived_at IS NULL AND owner_id IS NULL)::int,
      'arquivadas', count(*) FILTER (WHERE archived_at IS NOT NULL)::int
    ),
    'channels', jsonb_build_object(
      'todos', count(*) FILTER (WHERE archived_at IS NULL)::int,
      'whatsapp', count(*) FILTER (WHERE archived_at IS NULL AND ch = 'whatsapp')::int,
      'instagram', count(*) FILTER (WHERE archived_at IS NULL AND ch = 'instagram')::int,
      'messenger', count(*) FILTER (WHERE archived_at IS NULL AND ch = 'messenger')::int,
      'telegram', count(*) FILTER (WHERE archived_at IS NULL AND ch = 'telegram')::int
    )
  )
  FROM scoped;
$$;

REVOKE ALL ON FUNCTION public.inbox_folder_and_channel_counts(uuid, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_folder_and_channel_counts(uuid, uuid, boolean, boolean) TO service_role;
