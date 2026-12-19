-- Tanda C: SEC-205 (credit_ledger atómico dentro de debit_ai_credits_atomic)
-- y DB-204 (quita DISTINCT ON innecesario en search_company_messages).

-- 1. debit_ai_credits_atomic con INSERT atómico en credit_ledger
DROP FUNCTION IF EXISTS public.debit_ai_credits_atomic(uuid, integer);

CREATE OR REPLACE FUNCTION public.debit_ai_credits_atomic(
  _company_id uuid,
  _qtd integer,
  _motivo text DEFAULT 'ia_mensagem',
  _ref text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _qty integer := GREATEST(1, COALESCE(_qtd, 1));
  _novo integer;
BEGIN
  UPDATE public.company
  SET creditos_saldo = GREATEST(0, COALESCE(creditos_saldo, 0) - _qty)
  WHERE id = _company_id
  RETURNING creditos_saldo INTO _novo;

  IF _novo IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.credit_ledger (company_id, delta, saldo_apos, motivo, ref)
  VALUES (_company_id, -_qty, _novo, COALESCE(NULLIF(btrim(_motivo), ''), 'ia_mensagem'), _ref);

  RETURN _novo;
END;
$function$;

REVOKE ALL ON FUNCTION public.debit_ai_credits_atomic(uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.debit_ai_credits_atomic(uuid, integer, text, text) TO postgres, service_role;

-- 2. search_company_messages sin DISTINCT ON innecesario (crm_cards ya tiene UNIQUE (company_id, numero))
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
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_escaped text;
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 35), 101));
  v_offset integer := GREATEST(0, COALESCE(p_offset, 0));
BEGIN
  v_escaped := replace(replace(replace(COALESCE(p_query, ''), '\', '\\'), '%', '\%'), '_', '\_');

  IF p_is_restricted THEN
    RETURN QUERY
    SELECT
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
    SELECT
      m.id, m.numero, m.contato_nome, m.texto, m.created_at, m.direcao, m.autor, m.midia_tipo
    FROM public.mensagens m
    WHERE m.company_id = p_company_id
      AND m.texto ILIKE ('%' || v_escaped || '%') ESCAPE '\'
    ORDER BY m.created_at DESC, m.id
    LIMIT v_limit
    OFFSET v_offset;
  END IF;
END;
$function$;
