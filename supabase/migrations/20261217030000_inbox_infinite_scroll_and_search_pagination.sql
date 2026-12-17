-- ============================================================================
-- Scroll infinito en Bandeja (Esperando Respuesta / Todos los filtros)
-- y paginación por offset en búsqueda global de mensajes
-- ============================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_crm_cards_company_direcao_ultima
  ON public.crm_cards (company_id, ultima_direcao, ultima_em DESC, id)
  WHERE ultima_em IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_crm_cards_company_ultima_all
  ON public.crm_cards (company_id, ultima_em DESC, id)
  WHERE ultima_em IS NOT NULL;

-- Reemplazar search_company_messages con soporte p_offset y escape seguro de comodines ILIKE
DROP FUNCTION IF EXISTS public.search_company_messages(uuid, uuid, text, integer, boolean);

CREATE OR REPLACE FUNCTION public.search_company_messages(
  p_company_id uuid,
  p_user_id uuid,
  p_query text,
  p_limit integer DEFAULT 35,
  p_is_restricted boolean DEFAULT false,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid,
  numero text,
  contato_nome text,
  texto text,
  created_at timestamp with time zone,
  direcao text,
  autor text,
  midia_tipo text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_escaped text;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 35), 101));
  v_offset integer := GREATEST(0, COALESCE(p_offset, 0));
BEGIN
  v_escaped := replace(replace(replace(COALESCE(p_query, ''), '\', '\\'), '%', '\%'), '_', '\_');

  IF p_is_restricted THEN
    RETURN QUERY
    SELECT DISTINCT ON (m.created_at, m.id)
      m.id, m.numero, m.contato_nome, m.texto, m.created_at, m.direcao, m.autor, m.midia_tipo
    FROM public.mensagens m
    JOIN public.crm_cards c ON c.company_id = m.company_id AND c.numero = m.numero
    WHERE m.company_id = p_company_id
      AND c.owner_id = p_user_id
      AND m.texto ILIKE ('%' || v_escaped || '%') ESCAPE '\'
    ORDER BY m.created_at DESC, m.id
    LIMIT v_limit
    OFFSET v_offset;
  ELSE
    RETURN QUERY
    SELECT m.id, m.numero, m.contato_nome, m.texto, m.created_at, m.direcao, m.autor, m.midia_tipo
    FROM public.mensagens m
    WHERE m.company_id = p_company_id
      AND m.texto ILIKE ('%' || v_escaped || '%') ESCAPE '\'
    ORDER BY m.created_at DESC, m.id
    LIMIT v_limit
    OFFSET v_offset;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.search_company_messages(uuid, uuid, text, integer, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_company_messages(uuid, uuid, text, integer, boolean, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
