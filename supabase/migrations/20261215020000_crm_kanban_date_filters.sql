-- Add date range filtering support (_date_field, _date_from, _date_to) to crm_kanban_snapshot
-- and covering indexes for stage entry and first contact date filters.

CREATE INDEX IF NOT EXISTS idx_crm_cards_kanban_entrou_stage
  ON public.crm_cards (company_id, stage_id, entrou_stage_em DESC, id ASC)
  WHERE stage_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_crm_cards_kanban_primeiro_contato
  ON public.crm_cards (company_id, stage_id, (coalesce(primeiro_contato_em, entrou_stage_em)) DESC, id ASC)
  WHERE stage_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.crm_kanban_snapshot(uuid,uuid,uuid,boolean,boolean,uuid[],uuid[],text,text,boolean,text,jsonb,integer);

CREATE OR REPLACE FUNCTION public.crm_kanban_snapshot(
  _company_id uuid,
  _pipeline_id uuid DEFAULT NULL,
  _user_id uuid DEFAULT NULL,
  _can_view_all boolean DEFAULT true,
  _modo_operacional boolean DEFAULT false,
  _my_dept_ids uuid[] DEFAULT ARRAY[]::uuid[],
  _my_pipeline_ids uuid[] DEFAULT ARRAY[]::uuid[],
  _owner_filter text DEFAULT 'all',
  _canal_filter text DEFAULT 'all',
  _show_archived boolean DEFAULT false,
  _search text DEFAULT '',
  _stage_limits jsonb DEFAULT '{}'::jsonb,
  _default_limit integer DEFAULT 40,
  _date_field text DEFAULT 'ultima_em',
  _date_from timestamptz DEFAULT NULL,
  _date_to timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _q text := btrim(coalesce(_search, ''));
  _df text := CASE
    WHEN _date_field IN ('ultima_em', 'entrou_stage_em', 'primeiro_contato_em') THEN _date_field
    ELSE 'ultima_em'
  END;
  _has_date_filter boolean := (_date_from IS NOT NULL OR _date_to IS NOT NULL);
  _has_pipe_restrict boolean := coalesce(array_length(_my_pipeline_ids, 1), 0) > 0;
  _stage_stats jsonb := '[]'::jsonb;
  _cards jsonb := '[]'::jsonb;
  _paused jsonb := '[]'::jsonb;
  _all_stage_counts jsonb := '[]'::jsonb;
  _card_numeros text[];
BEGIN
  WITH visible_stages AS (
    SELECT
      s.id,
      s.pipeline_id,
      s.tipo,
      coalesce(s.arquivar_perdidos_dias, 0) AS arquivar_dias,
      s.ordem
    FROM public.crm_stage s
    WHERE s.company_id = _company_id
      AND (_pipeline_id IS NULL OR s.pipeline_id = _pipeline_id)
  ),
  stats AS (
    SELECT
      s.id AS stage_id,
      count(c.id)::int AS count,
      coalesce(sum(coalesce(c.valor, 0)), 0)::numeric AS total_valor
    FROM visible_stages s
    LEFT JOIN public.crm_cards c
      ON c.company_id = _company_id
     AND c.stage_id = s.id
     AND (c.pipeline_id = s.pipeline_id OR c.pipeline_id IS NULL)
     AND (c.tipo_contato IS NULL OR c.tipo_contato <> 'interno')
     AND (
       _can_view_all
       OR (_modo_operacional AND c.department_id IS NOT NULL AND c.department_id = ANY(_my_dept_ids))
       OR (NOT _modo_operacional AND (c.owner_id IS NULL OR c.owner_id = _user_id OR (_has_pipe_restrict AND c.department_id IS NOT NULL AND c.department_id = ANY(_my_dept_ids))))
     )
     AND (_owner_filter = 'all' OR (_owner_filter = '_none' AND c.owner_id IS NULL) OR (_owner_filter <> '_none' AND c.owner_id::text = _owner_filter))
     AND (_canal_filter = 'all' OR (_canal_filter = '_none' AND c.canal_entrada IS NULL) OR (_canal_filter <> '_none' AND c.canal_entrada = _canal_filter))
     AND (_show_archived OR s.tipo <> 'perda' OR s.arquivar_dias <= 0 OR coalesce(c.perdido_em, c.entrou_stage_em, c.updated_at, now()) > now() - make_interval(days => s.arquivar_dias))
     AND (_q = '' OR coalesce(c.nome, '') ILIKE '%' || _q || '%' OR coalesce(c.numero, '') ILIKE '%' || _q || '%' OR array_to_string(coalesce(c.tags, ARRAY[]::text[]), ' ') ILIKE '%' || _q || '%')
     AND (
       NOT _has_date_filter
       OR (_df = 'ultima_em' AND (_date_from IS NULL OR c.ultima_em >= _date_from) AND (_date_to IS NULL OR c.ultima_em <= _date_to))
       OR (_df = 'entrou_stage_em' AND (_date_from IS NULL OR c.entrou_stage_em >= _date_from) AND (_date_to IS NULL OR c.entrou_stage_em <= _date_to))
       OR (_df = 'primeiro_contato_em' AND (_date_from IS NULL OR coalesce(c.primeiro_contato_em, c.entrou_stage_em) >= _date_from) AND (_date_to IS NULL OR coalesce(c.primeiro_contato_em, c.entrou_stage_em) <= _date_to))
     )
    GROUP BY s.id
  ),
  top_cards AS (
    SELECT lc.*
    FROM visible_stages s
    CROSS JOIN LATERAL (
      SELECT
        c.id, c.company_id, c.numero, c.nome, c.foto_url, c.owner_id,
        c.pipeline_id, c.stage_id, c.department_id, c.canal_entrada, c.canal_custom,
        c.tipo_contato, c.tags, c.valor, c.proxima_acao, c.ultima_mensagem,
        c.ultima_direcao, c.ultima_em, c.entrou_stage_em, c.primeiro_contato_em, c.perdido_em,
        c.updated_at, c.ultimo_analise_ia_em, c.status,
        c.campos_extras->'ultimo_diagnostico_ia'->>'etapa_sugerida_id' AS diag_sugerida_id,
        c.campos_extras->'ultimo_diagnostico_ia'->>'etapa_sugerida_nome' AS diag_sugerida_nome
      FROM public.crm_cards c
      WHERE c.company_id = _company_id
        AND c.stage_id = s.id
        AND (c.pipeline_id = s.pipeline_id OR c.pipeline_id IS NULL)
        AND (c.tipo_contato IS NULL OR c.tipo_contato <> 'interno')
        AND (
          _can_view_all
          OR (_modo_operacional AND c.department_id IS NOT NULL AND c.department_id = ANY(_my_dept_ids))
          OR (NOT _modo_operacional AND (c.owner_id IS NULL OR c.owner_id = _user_id OR (_has_pipe_restrict AND c.department_id IS NOT NULL AND c.department_id = ANY(_my_dept_ids))))
        )
        AND (_owner_filter = 'all' OR (_owner_filter = '_none' AND c.owner_id IS NULL) OR (_owner_filter <> '_none' AND c.owner_id::text = _owner_filter))
        AND (_canal_filter = 'all' OR (_canal_filter = '_none' AND c.canal_entrada IS NULL) OR (_canal_filter <> '_none' AND c.canal_entrada = _canal_filter))
        AND (_show_archived OR s.tipo <> 'perda' OR s.arquivar_dias <= 0 OR coalesce(c.perdido_em, c.entrou_stage_em, c.updated_at, now()) > now() - make_interval(days => s.arquivar_dias))
        AND (_q = '' OR coalesce(c.nome, '') ILIKE '%' || _q || '%' OR coalesce(c.numero, '') ILIKE '%' || _q || '%' OR array_to_string(coalesce(c.tags, ARRAY[]::text[]), ' ') ILIKE '%' || _q || '%')
        AND (
          NOT _has_date_filter
          OR (_df = 'ultima_em' AND (_date_from IS NULL OR c.ultima_em >= _date_from) AND (_date_to IS NULL OR c.ultima_em <= _date_to))
          OR (_df = 'entrou_stage_em' AND (_date_from IS NULL OR c.entrou_stage_em >= _date_from) AND (_date_to IS NULL OR c.entrou_stage_em <= _date_to))
          OR (_df = 'primeiro_contato_em' AND (_date_from IS NULL OR coalesce(c.primeiro_contato_em, c.entrou_stage_em) >= _date_from) AND (_date_to IS NULL OR coalesce(c.primeiro_contato_em, c.entrou_stage_em) <= _date_to))
        )
      ORDER BY c.ultima_em DESC NULLS LAST, c.id ASC
      LIMIT greatest(1, least(500, coalesce((_stage_limits->>s.id::text)::int, _default_limit)))
    ) lc
    ORDER BY lc.ultima_em DESC NULLS LAST, lc.id ASC
  ),
  all_counts AS (
    SELECT
      c.stage_id,
      count(*)::int AS count
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
      AND c.stage_id IS NOT NULL
      AND (c.tipo_contato IS NULL OR c.tipo_contato <> 'interno')
    GROUP BY c.stage_id
  )
  SELECT
    coalesce((SELECT jsonb_agg(jsonb_build_object('stage_id', st.stage_id, 'count', st.count, 'total_valor', st.total_valor)) FROM stats st), '[]'::jsonb),
    coalesce((SELECT jsonb_agg(to_jsonb(tc.*)) FROM top_cards tc), '[]'::jsonb),
    coalesce((SELECT array_agg(DISTINCT tc.numero) FROM top_cards tc WHERE tc.numero IS NOT NULL), ARRAY[]::text[]),
    coalesce((SELECT jsonb_agg(jsonb_build_object('stage_id', ac.stage_id, 'count', ac.count)) FROM all_counts ac), '[]'::jsonb)
  INTO _stage_stats, _cards, _card_numeros, _all_stage_counts;

  IF coalesce(array_length(_card_numeros, 1), 0) > 0 THEN
    SELECT coalesce(jsonb_agg(cp.numero), '[]'::jsonb)
    INTO _paused
    FROM public.contact_pause cp
    WHERE cp.company_id = _company_id
      AND cp.pausado = true
      AND cp.numero = ANY(_card_numeros);
  END IF;

  RETURN jsonb_build_object(
    'stage_stats', _stage_stats,
    'cards', _cards,
    'paused_numeros', _paused,
    'all_stage_counts', _all_stage_counts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.crm_kanban_snapshot(uuid,uuid,uuid,boolean,boolean,uuid[],uuid[],text,text,boolean,text,jsonb,integer,text,timestamptz,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_kanban_snapshot(uuid,uuid,uuid,boolean,boolean,uuid[],uuid[],text,text,boolean,text,jsonb,integer,text,timestamptz,timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';
