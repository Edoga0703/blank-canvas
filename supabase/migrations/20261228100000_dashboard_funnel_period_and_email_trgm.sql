-- ============================================================================
-- QA Fix 2026-12-28:
-- 1) Filter dashboard_crm_summary._stage_counts by period [_start, _end] so
--    the funnel recalculates with "Hoy / 7d / 30d / 90d / custom" like KPIs.
-- 2) Add GIN trigram index on crm_cards.email to speed up inbox contact search.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_crm_cards_email_trgm
  ON public.crm_cards USING gin (email gin_trgm_ops);

CREATE OR REPLACE FUNCTION public.dashboard_crm_summary(
  _company_id uuid,
  _start timestamptz,
  _end timestamptz DEFAULT NULL,
  _range_end timestamptz DEFAULT NULL,
  _owner_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _primary_pipe_id uuid;
  _now timestamptz := now();
  _sched_from timestamptz := CASE WHEN _end IS NOT NULL THEN _start ELSE _now END;
  _sched_to timestamptz := coalesce(_range_end, _now + interval '30 days');
  _cards_summary jsonb;
  _stage_counts jsonb;
  _sources jsonb;
  _channels jsonb;
  _leads_by_channel jsonb;
  _active_leads_by_user jsonb;
  _sales_summary jsonb;
  _revenue_by_day jsonb;
  _owner_wins jsonb;
  _sales_by_item jsonb;
  _scheduled_count int := 0;
  _csat_summary jsonb;
  _conv_summary jsonb;
  _ai_summary jsonb;
  _loss_descriptions jsonb;
BEGIN
  SELECT p.id
  INTO _primary_pipe_id
  FROM public.crm_pipeline p
  WHERE p.company_id = _company_id
    AND p.ativo = true
  ORDER BY CASE WHEN p.tipo = 'comercial' THEN 0 ELSE 1 END, p.ordem ASC
  LIMIT 1;

  -- 1) Agregaciones sobre crm_cards (excluyendo archivados)
  WITH base_cards AS (
    SELECT
      c.id,
      c.numero,
      c.stage_id,
      coalesce(c.valor, 0)::numeric AS valor,
      coalesce(nullif(btrim(c.origem), ''), 'Sin especificar') AS origem_clean,
      CASE
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%whatsapp%' THEN 'whatsapp'
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%instagram%' THEN 'instagram'
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%messenger%'
          OR lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%facebook%' THEN 'messenger'
        ELSE lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp'))
      END AS norm_channel,
      c.owner_id,
      c.regua_status,
      coalesce(s.pipeline_id, c.pipeline_id) AS eff_pipe_id,
      s.id AS stage_exists_id,
      s.nome AS stage_nome,
      coalesce(s.ordem, 0)::int AS stage_ordem,
      coalesce(s.tipo::text, 'normal') AS stage_tipo,
      coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) AS created_eff,
      c.updated_at,
      c.entrou_stage_em
    FROM public.crm_cards c
    LEFT JOIN public.crm_stage s ON s.id = c.stage_id
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
  ),
  flagged AS (
    SELECT
      bc.*,
      (bc.created_eff IS NOT NULL AND bc.created_eff >= _start AND (_end IS NULL OR bc.created_eff <= _end)) AS created_in_range,
      (bc.updated_at IS NOT NULL AND bc.updated_at >= _start AND (_end IS NULL OR bc.updated_at <= _end)) AS updated_in_range,
      (bc.entrou_stage_em IS NOT NULL AND bc.entrou_stage_em >= _start AND (_end IS NULL OR bc.entrou_stage_em <= _end)) AS entered_in_range
    FROM base_cards bc
  )
  SELECT jsonb_build_object(
    'pipelineValue', coalesce(sum(valor) FILTER (
      WHERE stage_exists_id IS NOT NULL
        AND stage_tipo NOT IN ('ganho', 'perda')
        AND (_primary_pipe_id IS NULL OR eff_pipe_id = _primary_pipe_id)
    ), 0),
    'lossCount', count(*) FILTER (WHERE stage_tipo = 'perda' AND updated_in_range)::int,
    'newLeads', count(*) FILTER (WHERE created_in_range)::int,
    'pendingFollowups', count(*) FILTER (WHERE regua_status = 'ativa')::int,
    'unassignedLeads', count(*) FILTER (WHERE stage_tipo NOT IN ('ganho', 'perda') AND owner_id IS NULL)::int
  )
  INTO _cards_summary
  FROM flagged;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'ordem', ordem, 'count', cnt)), '[]'::jsonb)
  INTO _stage_counts
  FROM (
    SELECT
      s.id,
      s.nome,
      coalesce(s.ordem, 0)::int AS ordem,
      count(*)::int AS cnt
    FROM public.crm_cards c
    JOIN public.crm_stage s ON s.id = c.stage_id
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND coalesce(s.tipo::text, 'normal') <> 'perda'
      AND (
        (coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) >= _start AND (_end IS NULL OR coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) <= _end))
        OR (c.updated_at >= _start AND (_end IS NULL OR c.updated_at <= _end))
        OR (c.entrou_stage_em >= _start AND (_end IS NULL OR c.entrou_stage_em <= _end))
      )
    GROUP BY s.id, s.nome, s.ordem
  ) sc;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', name, 'value', cnt)), '[]'::jsonb)
  INTO _sources
  FROM (
    SELECT
      coalesce(nullif(btrim(c.origem), ''), 'Sin especificar') AS name,
      count(*)::int AS cnt
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND (
        (coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) >= _start AND (_end IS NULL OR coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) <= _end))
        OR (c.updated_at >= _start AND (_end IS NULL OR c.updated_at <= _end))
        OR (c.entrou_stage_em >= _start AND (_end IS NULL OR c.entrou_stage_em <= _end))
      )
    GROUP BY 1
    ORDER BY cnt DESC
    LIMIT 6
  ) src;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', ch, 'value', cnt)), '[]'::jsonb)
  INTO _channels
  FROM (
    SELECT
      CASE
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%whatsapp%' THEN 'whatsapp'
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%instagram%' THEN 'instagram'
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%messenger%'
          OR lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%facebook%' THEN 'messenger'
        ELSE lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp'))
      END AS ch,
      count(*)::int AS cnt
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND (
        (coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) >= _start AND (_end IS NULL OR coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) <= _end))
        OR (c.updated_at >= _start AND (_end IS NULL OR c.updated_at <= _end))
        OR (c.entrou_stage_em >= _start AND (_end IS NULL OR c.entrou_stage_em <= _end))
      )
    GROUP BY 1
    ORDER BY cnt DESC
  ) chs;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', ch, 'value', cnt)), '[]'::jsonb)
  INTO _leads_by_channel
  FROM (
    SELECT
      CASE
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%whatsapp%' THEN 'whatsapp'
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%instagram%' THEN 'instagram'
        WHEN lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%messenger%'
          OR lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp')) LIKE '%facebook%' THEN 'messenger'
        ELSE lower(coalesce(c.canal_chat, c.canal_entrada, 'whatsapp'))
      END AS ch,
      count(*)::int AS cnt
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) >= _start
      AND (_end IS NULL OR coalesce(c.primeiro_contato_em, c.updated_at, c.entrou_stage_em) <= _end)
    GROUP BY 1
    ORDER BY cnt DESC
  ) lch;

  SELECT coalesce(jsonb_object_agg(owner_id::text, cnt), '{}'::jsonb)
  INTO _active_leads_by_user
  FROM (
    SELECT c.owner_id, count(*)::int AS cnt
    FROM public.crm_cards c
    JOIN public.crm_stage s ON s.id = c.stage_id
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND c.owner_id IS NOT NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND coalesce(s.tipo::text, 'normal') NOT IN ('ganho', 'perda')
    GROUP BY c.owner_id
  ) alu;

  -- 2) Ventas unificadas: crm_venda + crm_cards en etapa 'ganho' sin fila en crm_venda
  WITH won_entries AS (
    SELECT
      (coalesce(v.valor_cents, 0) / 100.0)::numeric AS val,
      v.vendido_em AS won_at,
      v.owner_id,
      coalesce(nullif(btrim(v.item_nome), ''), 'Otros') AS item_name
    FROM public.crm_venda v
    WHERE v.company_id = _company_id
      AND (_owner_id IS NULL OR v.owner_id = _owner_id)
      AND v.vendido_em >= _start
      AND (_end IS NULL OR v.vendido_em <= _end)

    UNION ALL

    SELECT
      coalesce(c.valor, 0)::numeric AS val,
      coalesce(c.entrou_stage_em, c.stage_entrou_em, c.updated_at, c.created_at) AS won_at,
      c.owner_id,
      coalesce(nullif(btrim(c.item_nome), ''), nullif(btrim(c.origem), ''), 'Otros') AS item_name
    FROM public.crm_cards c
    JOIN public.crm_stage s ON s.id = c.stage_id
    WHERE c.company_id = _company_id
      AND c.archived_at IS NULL
      AND coalesce(s.tipo::text, 'normal') = 'ganho'
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND coalesce(c.entrou_stage_em, c.stage_entrou_em, c.updated_at, c.created_at) >= _start
      AND (_end IS NULL OR coalesce(c.entrou_stage_em, c.stage_entrou_em, c.updated_at, c.created_at) <= _end)
      AND NOT EXISTS (
        SELECT 1
        FROM public.crm_venda v
        WHERE v.company_id = _company_id
          AND v.card_id = c.id
      )
  )
  SELECT
    jsonb_build_object(
      'revenueWon', coalesce(round(sum(val), 2), 0),
      'salesCount', count(*)::int
    ),
    coalesce((
      SELECT jsonb_object_agg(day_key, day_val)
      FROM (
        SELECT
          to_char(won_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
          round(sum(val), 2) AS day_val
        FROM won_entries
        WHERE won_at IS NOT NULL
        GROUP BY 1
      ) rbd
    ), '{}'::jsonb),
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('owner_id', owner_id, 'value', cnt))
      FROM (
        SELECT owner_id, count(*)::int AS cnt
        FROM won_entries
        WHERE owner_id IS NOT NULL
        GROUP BY owner_id
        ORDER BY cnt DESC
        LIMIT 6
      ) ow
    ), '[]'::jsonb),
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', item_name, 'value', item_val))
      FROM (
        SELECT item_name, round(sum(val), 2) AS item_val
        FROM won_entries
        GROUP BY item_name
        ORDER BY item_val DESC
        LIMIT 10
      ) sbi
    ), '[]'::jsonb)
  INTO _sales_summary, _revenue_by_day, _owner_wins, _sales_by_item
  FROM won_entries;

  -- 3) Compromisos agendados
  SELECT count(*)::int
  INTO _scheduled_count
  FROM public.mensagem_agendada ma
  WHERE ma.company_id = _company_id
    AND ma.tipo = 'compromisso'
    AND coalesce(ma.status, '') <> 'cancelado'
    AND ma.agendado_para >= _sched_from
    AND ma.agendado_para <= _sched_to
    AND (
      _owner_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.crm_cards c
        WHERE c.company_id = _company_id AND c.owner_id = _owner_id AND c.numero = ma.numero
      )
    );

  -- 4) CSAT
  SELECT jsonb_build_object(
    'csatSent', count(*)::int,
    'csatCount', count(*) FILTER (WHERE score IS NOT NULL AND score BETWEEN 1 AND 5)::int,
    'csatSumScore', coalesce(sum(score) FILTER (WHERE score IS NOT NULL AND score BETWEEN 1 AND 5), 0),
    'csatPromoters', count(*) FILTER (WHERE score = 5)::int,
    'csatNeutrals', count(*) FILTER (WHERE score = 4)::int,
    'csatDetractors', count(*) FILTER (WHERE score IS NOT NULL AND score BETWEEN 1 AND 3)::int
  )
  INTO _csat_summary
  FROM public.csat_response cr
  WHERE cr.company_id = _company_id
    AND cr.created_at >= _start
    AND (_end IS NULL OR cr.created_at <= _end)
    AND (
      _owner_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.crm_cards c
        WHERE c.company_id = _company_id AND c.owner_id = _owner_id AND c.numero = cr.numero
      )
    );

  -- 5) Conversas / atendimento sobre mensagens do periodo
  WITH scoped_msgs AS (
    SELECT m.numero, m.direcao, m.autor, m.created_at
    FROM public.mensagens m
    WHERE m.company_id = _company_id
      AND m.created_at >= _start
      AND (_end IS NULL OR m.created_at <= _end)
      AND coalesce(m.numero, '') NOT LIKE '%@g.us%'
      AND (
        _owner_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.crm_cards c
          WHERE c.company_id = _company_id AND c.owner_id = _owner_id AND c.numero = m.numero
        )
      )
    ORDER BY m.created_at DESC
    LIMIT 20000
  ),
  per_thread AS (
    SELECT
      numero,
      min(created_at) AS first_ts,
      max(created_at) AS last_ts,
      (array_agg(
        CASE WHEN direcao IN ('entrada', 'in') THEN 'in' ELSE 'out' END
        ORDER BY created_at DESC
      ))[1] AS last_dir,
      min(created_at) FILTER (WHERE direcao IN ('entrada', 'in')) AS first_in
    FROM scoped_msgs
    GROUP BY numero
  ),
  first_replies AS (
    SELECT
      pt.numero,
      min(sm.created_at) AS first_out_after_in
    FROM per_thread pt
    JOIN scoped_msgs sm
      ON sm.numero = pt.numero
     AND sm.direcao NOT IN ('entrada', 'in')
     AND pt.first_in IS NOT NULL
     AND sm.created_at >= pt.first_in
    GROUP BY pt.numero
  ),
  online_agents AS (
    SELECT count(DISTINCT lower(btrim(autor)))::int AS cnt
    FROM scoped_msgs
    WHERE direcao NOT IN ('entrada', 'in')
      AND created_at >= _now - interval '30 minutes'
      AND nullif(btrim(autor), '') IS NOT NULL
      AND lower(btrim(autor)) NOT IN ('ia', 'automacao', 'bot', 'sistema', 'system', 'agente')
  )
  SELECT jsonb_build_object(
    'convTotal', count(*)::int,
    'convAguardando', count(*) FILTER (WHERE pt.last_dir = 'in' AND pt.last_ts >= _now - interval '7 days')::int,
    'convEmAtendimento', count(*) FILTER (WHERE NOT (pt.last_dir = 'in' AND pt.last_ts >= _now - interval '7 days') AND pt.last_ts >= _now - interval '24 hours')::int,
    'convFinalizados', count(*) FILTER (WHERE NOT (pt.last_dir = 'in' AND pt.last_ts >= _now - interval '7 days') AND pt.last_ts < _now - interval '24 hours')::int,
    'tempoEsperaMin', coalesce(round(avg(extract(epoch FROM (fr.first_out_after_in - pt.first_in)) / 60.0) FILTER (WHERE fr.first_out_after_in IS NOT NULL AND pt.first_in IS NOT NULL))::int, 0),
    'tempoAtendimentoMin', coalesce(round(avg(extract(epoch FROM (pt.last_ts - pt.first_ts)) / 60.0) FILTER (WHERE pt.last_ts > pt.first_ts))::int, 0),
    'atendentesOnline', coalesce((SELECT cnt FROM online_agents), 0)
  )
  INTO _conv_summary
  FROM per_thread pt
  LEFT JOIN first_replies fr ON fr.numero = pt.numero;

  -- 6) IA logs
  WITH ai_rows AS (
    SELECT
      CASE
        WHEN jsonb_typeof(al.detalhes) = 'object' THEN al.detalhes
        ELSE NULL
      END AS d
    FROM public.audit_log al
    WHERE al.company_id = _company_id
      AND al.acao = 'ai_response'
      AND al.created_at >= _start
      AND (_end IS NULL OR al.created_at <= _end)
  ),
  ai_scoped AS (
    SELECT d
    FROM ai_rows
    WHERE d IS NOT NULL
      AND (
        _owner_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.crm_cards c
          WHERE c.company_id = _company_id AND c.owner_id = _owner_id AND c.numero = coalesce(d->>'number', '')
        )
      )
  )
  SELECT jsonb_build_object(
    'aiHandledCount', count(DISTINCT nullif(d->>'number', ''))::int,
    'aiQualifiedCount', count(*) FILTER (WHERE upper(coalesce(d->>'response', '')) LIKE '%[QUALIFICADO]%')::int,
    'aiHandoffCount', count(*) FILTER (WHERE upper(coalesce(d->>'response', '')) LIKE '%[HANDOFF]%')::int
  )
  INTO _ai_summary
  FROM ai_scoped;

  -- 7) Perdidas (descripciones para suma de valor perdido)
  SELECT coalesce(jsonb_agg(le.descricao), '[]'::jsonb)
  INTO _loss_descriptions
  FROM public.lead_evento le
  WHERE le.company_id = _company_id
    AND le.tipo = 'perda'
    AND le.created_at >= _start
    AND (_end IS NULL OR le.created_at <= _end)
    AND le.descricao IS NOT NULL
    AND (
      _owner_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.crm_cards c
        WHERE c.company_id = _company_id AND c.owner_id = _owner_id AND c.id = le.card_id
      )
    );

  RETURN jsonb_build_object(
    'primaryPipeId', _primary_pipe_id,
    'cards', coalesce(_cards_summary, '{}'::jsonb),
    'stageCounts', coalesce(_stage_counts, '[]'::jsonb),
    'sources', coalesce(_sources, '[]'::jsonb),
    'channels', coalesce(_channels, '[]'::jsonb),
    'leadsByChannel', coalesce(_leads_by_channel, '[]'::jsonb),
    'activeLeadsByUser', coalesce(_active_leads_by_user, '{}'::jsonb),
    'sales', coalesce(_sales_summary, '{}'::jsonb),
    'revenueByDay', coalesce(_revenue_by_day, '{}'::jsonb),
    'ownerWins', coalesce(_owner_wins, '[]'::jsonb),
    'salesByItem', coalesce(_sales_by_item, '[]'::jsonb),
    'scheduledCount', coalesce(_scheduled_count, 0),
    'csat', coalesce(_csat_summary, '{}'::jsonb),
    'conv', coalesce(_conv_summary, '{}'::jsonb),
    'ai', coalesce(_ai_summary, '{}'::jsonb),
    'lossDescriptions', coalesce(_loss_descriptions, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.dashboard_crm_summary(uuid, timestamptz, timestamptz, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_crm_summary(uuid, timestamptz, timestamptz, timestamptz, uuid) TO service_role;
