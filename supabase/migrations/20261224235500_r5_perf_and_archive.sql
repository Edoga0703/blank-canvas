-- ============================================================================
-- Migracion Gemela #58 — Fix enum stage_tipo en team_performance_summary/scorecard,
-- columna archived_at en crm_cards (Archivar chats en todos los canales) +
-- RPC dashboard_crm_summary (agregacion 100% en PostgreSQL).
-- CERO cambios sobre public.mensagens. CERO cambios sobre TuCuentaFacil.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PARTE 1: Corregir bug enum stage_tipo ("aberto" -> 'normal') en
-- public.team_performance_summary y public.agent_performance_scorecard
-- ----------------------------------------------------------------------------
-- Team Performance & Agent Scorecard RPCs (v1.1 — Normalized Channels + Weighted Summary + Aligned Contract)
-- Twin migration #38: keep identical in supabase/migrations/ and docs/sql/

CREATE INDEX IF NOT EXISTS idx_crm_cards_company_owner_ultima
  ON public.crm_cards (company_id, owner_id, ultima_em DESC)
  WHERE owner_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_csat_response_company_enviado_por
  ON public.csat_response (company_id, enviado_por, respondido_em DESC)
  WHERE enviado_por IS NOT NULL;

-- ============================================================================
-- 1) RPC: public.team_performance_summary
-- ============================================================================
CREATE OR REPLACE FUNCTION public.team_performance_summary(
  _company_id uuid,
  _from timestamptz,
  _to timestamptz,
  _department_id uuid DEFAULT NULL,
  _channel text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  _year_month text := to_char(_to AT TIME ZONE 'UTC', 'YYYY-MM');
  _currency text := 'BRL';
  _norm_channel text := lower(nullif(btrim(_channel), ''));
  _agents jsonb := '[]'::jsonb;
  _summary jsonb := '{}'::jsonb;
BEGIN
  SELECT coalesce(moeda, 'BRL') INTO _currency
  FROM public.company
  WHERE id = _company_id;

  WITH roster AS (
    SELECT
      cu.user_id,
      coalesce(nullif(btrim(p.nome_completo), ''), nullif(btrim(p.nome), ''), p.email, 'Atendente') AS nome,
      p.avatar_url,
      cu.role,
      cu.ativo,
      coalesce(cu.max_chats, 5) AS max_chats,
      coalesce(cu.is_in_distribution, false) AS is_in_distribution,
      p.last_seen_at,
      (
        SELECT d.nome
        FROM public.department_member dm
        JOIN public.department d ON d.id = dm.department_id AND d.company_id = _company_id
        WHERE dm.user_id = cu.user_id
        ORDER BY d.nome ASC
        LIMIT 1
      ) AS department_name
    FROM public.company_user cu
    LEFT JOIN public.profiles p ON p.user_id = cu.user_id
    WHERE cu.company_id = _company_id
      AND cu.ativo = true
      AND (
        _department_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.department_member dm
          WHERE dm.user_id = cu.user_id
            AND dm.department_id = _department_id
        )
      )
  ),
  raw_msgs AS (
    SELECT
      m.numero,
      m.direcao,
      m.autor,
      m.user_id,
      m.created_at,
      CASE
        WHEN lower(coalesce(m.provider, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
        WHEN lower(coalesce(m.provider, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
        WHEN lower(coalesce(m.provider, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
        ELSE lower(coalesce(m.provider, 'whatsapp'))
      END AS canal
    FROM public.mensagens m
    WHERE m.company_id = _company_id
      AND m.created_at >= (_from - interval '24 hours')
      AND m.created_at <= _to
      AND m.numero IS NOT NULL
      AND (
        _norm_channel IS NULL
        OR (
          CASE
            WHEN lower(coalesce(m.provider, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
            WHEN lower(coalesce(m.provider, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
            WHEN lower(coalesce(m.provider, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
            ELSE lower(coalesce(m.provider, 'whatsapp'))
          END
        ) = _norm_channel
      )
  ),
  ordered_msgs AS (
    SELECT
      rm.*,
      lag(rm.created_at) OVER (PARTITION BY rm.numero ORDER BY rm.created_at) AS prev_at,
      lag(rm.direcao) OVER (PARTITION BY rm.numero ORDER BY rm.created_at) AS prev_dir,
      lag(rm.autor) OVER (PARTITION BY rm.numero ORDER BY rm.created_at) AS prev_autor
    FROM raw_msgs rm
  ),
  sessions_tagged AS (
    SELECT
      om.*,
      sum(
        CASE
          WHEN om.prev_at IS NULL OR (om.created_at - om.prev_at) > interval '4 hours' THEN 1
          ELSE 0
        END
      ) OVER (PARTITION BY om.numero ORDER BY om.created_at) AS session_seq
    FROM ordered_msgs om
  ),
  session_bounds AS (
    SELECT
      st.numero,
      st.session_seq,
      min(st.created_at) FILTER (WHERE st.direcao = 'entrada') AS first_in_at,
      (array_agg(st.created_at ORDER BY st.created_at)
        FILTER (WHERE st.direcao = 'saida' AND st.autor IN ('humano', 'atendente') AND st.user_id IS NOT NULL))[1] AS first_human_at,
      (array_agg(st.user_id ORDER BY st.created_at)
        FILTER (WHERE st.direcao = 'saida' AND st.autor IN ('humano', 'atendente') AND st.user_id IS NOT NULL))[1] AS first_human_user_id
    FROM sessions_tagged st
    GROUP BY st.numero, st.session_seq
  ),
  frt_rows AS (
    SELECT
      sb.first_human_user_id AS user_id,
      extract(epoch FROM (sb.first_human_at - sb.first_in_at))::numeric AS frt_sec,
      (sb.first_human_at - sb.first_in_at) <= interval '24 hours' AS within_24h
    FROM session_bounds sb
    JOIN roster r ON r.user_id = sb.first_human_user_id
    WHERE sb.first_in_at IS NOT NULL
      AND sb.first_in_at >= _from
      AND sb.first_in_at <= _to
      AND sb.first_human_at IS NOT NULL
      AND sb.first_human_at >= sb.first_in_at
  ),
  tmr_rows AS (
    SELECT
      st.user_id,
      extract(epoch FROM (st.created_at - st.prev_at))::numeric AS tmr_sec
    FROM sessions_tagged st
    JOIN roster r ON r.user_id = st.user_id
    WHERE st.created_at >= _from
      AND st.created_at <= _to
      AND st.direcao = 'saida'
      AND st.autor IN ('humano', 'atendente')
      AND st.prev_dir = 'entrada'
      AND st.prev_at IS NOT NULL
      AND (st.created_at - st.prev_at) BETWEEN interval '0 seconds' AND interval '24 hours'
  ),
  handoff_rows AS (
    SELECT
      st.user_id,
      extract(epoch FROM (st.created_at - st.prev_at))::numeric AS handoff_sec
    FROM sessions_tagged st
    JOIN roster r ON r.user_id = st.user_id
    WHERE st.created_at >= _from
      AND st.created_at <= _to
      AND st.direcao = 'saida'
      AND st.autor IN ('humano', 'atendente')
      AND st.prev_autor = 'ia'
      AND st.prev_at IS NOT NULL
      AND (st.created_at - st.prev_at) BETWEEN interval '0 seconds' AND interval '24 hours'
  ),
  msg_activity AS (
    SELECT
      m.user_id,
      count(*)::int AS messages_sent,
      count(DISTINCT m.numero)::int AS chats_handled,
      max(m.created_at) AS last_msg_at
    FROM public.mensagens m
    WHERE m.company_id = _company_id
      AND m.created_at >= _from
      AND m.created_at <= _to
      AND m.direcao = 'saida'
      AND m.autor IN ('humano', 'atendente')
      AND m.user_id IS NOT NULL
      AND (
        _norm_channel IS NULL
        OR (
          CASE
            WHEN lower(coalesce(m.provider, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
            WHEN lower(coalesce(m.provider, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
            WHEN lower(coalesce(m.provider, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
            ELSE lower(coalesce(m.provider, 'whatsapp'))
          END
        ) = _norm_channel
      )
    GROUP BY m.user_id
  ),
  frt_agg AS (
    SELECT
      user_id,
      count(*)::int AS frt_n,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY frt_sec))::int AS frt_median_sec,
      round(percentile_cont(0.9) WITHIN GROUP (ORDER BY frt_sec))::int AS frt_p90_sec,
      round(avg(frt_sec))::int AS frt_avg_sec,
      round(100.0 * count(*) FILTER (WHERE within_24h) / nullif(count(*), 0), 1) AS meta_24h_compliance_pct
    FROM frt_rows
    GROUP BY user_id
  ),
  tmr_agg AS (
    SELECT
      user_id,
      count(*)::int AS tmr_n,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY tmr_sec))::int AS tmr_median_sec,
      round(percentile_cont(0.9) WITHIN GROUP (ORDER BY tmr_sec))::int AS tmr_p90_sec
    FROM tmr_rows
    GROUP BY user_id
  ),
  handoff_agg AS (
    SELECT
      user_id,
      count(*)::int AS handoff_n,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY handoff_sec))::int AS handoff_pickup_sec
    FROM handoff_rows
    GROUP BY user_id
  ),
  live_cards AS (
    SELECT
      c.owner_id AS user_id,
      count(*)::int AS open_chats_count,
      count(*) FILTER (WHERE c.ultima_direcao = 'entrada')::int AS unanswered_count,
      max(
        CASE WHEN c.ultima_direcao = 'entrada' AND c.ultima_em IS NOT NULL
          THEN floor(extract(epoch FROM (now() - c.ultima_em)) / 60.0)::int
          ELSE NULL
        END
      ) AS oldest_wait_min,
      count(*) FILTER (
        WHERE c.ultima_direcao = 'entrada'
          AND c.ultima_em IS NOT NULL
          AND (now() - c.ultima_em) BETWEEN interval '20 hours' AND interval '24 hours'
      )::int AS meta_24h_at_risk_count,
      count(*) FILTER (WHERE coalesce(s.sla_horas, 0) > 0)::int AS sla_tracked_count,
      count(*) FILTER (
        WHERE coalesce(s.sla_horas, 0) > 0
          AND c.ultima_direcao = 'entrada'
          AND c.ultima_em IS NOT NULL
          AND (now() - c.ultima_em) > make_interval(hours => s.sla_horas)
      )::int AS sla_breached_count
    FROM public.crm_cards c
    LEFT JOIN public.crm_stage s ON s.id = c.stage_id
    WHERE c.company_id = _company_id
      AND c.owner_id IS NOT NULL
      AND coalesce(s.tipo::text, 'normal') NOT IN ('ganho', 'perda')
      AND (
        _norm_channel IS NULL
        OR (
          CASE
            WHEN lower(coalesce(c.canal_chat, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
            WHEN lower(coalesce(c.canal_chat, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
            WHEN lower(coalesce(c.canal_chat, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
            ELSE lower(coalesce(c.canal_chat, 'whatsapp'))
          END
        ) = _norm_channel
      )
    GROUP BY c.owner_id
  ),
  transfers_agg AS (
    SELECT
      c.transfer_de_user_id AS user_id,
      count(*)::int AS transfers_out_count
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
      AND c.transfer_de_user_id IS NOT NULL
      AND c.transfer_em >= _from
      AND c.transfer_em <= _to
    GROUP BY c.transfer_de_user_id
  ),
  rel_base AS (
    SELECT
      ar.atendente_id AS user_id,
      ar.numero,
      ar.situacao,
      ar.iniciado_em,
      ar.finalizado_em,
      EXISTS (
        SELECT 1
        FROM public.mensagens m2
        WHERE m2.company_id = _company_id
          AND m2.numero = ar.numero
          AND m2.direcao = 'entrada'
          AND ar.finalizado_em IS NOT NULL
          AND m2.created_at > ar.finalizado_em
          AND m2.created_at <= ar.finalizado_em + interval '48 hours'
      ) AS reopened_48h
    FROM public.atendimento_relatorio ar
    JOIN roster r ON r.user_id = ar.atendente_id
    WHERE ar.company_id = _company_id
      AND ar.atendente_id IS NOT NULL
      AND ar.finalizado_em >= _from
      AND ar.finalizado_em <= _to
  ),
  rel_agg AS (
    SELECT
      user_id,
      count(*) FILTER (WHERE situacao = 'resolvido')::int AS resolved_count,
      round(
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY extract(epoch FROM (finalizado_em - iniciado_em))
        ) FILTER (WHERE iniciado_em IS NOT NULL AND finalizado_em >= iniciado_em)
      )::int AS aht_median_sec,
      round(
        100.0 * count(*) FILTER (WHERE situacao = 'resolvido' AND NOT reopened_48h)
        / nullif(count(*) FILTER (WHERE situacao = 'resolvido'), 0),
        1
      ) AS fcr_rate_pct,
      round(
        100.0 * count(*) FILTER (WHERE situacao = 'resolvido' AND reopened_48h)
        / nullif(count(*) FILTER (WHERE situacao = 'resolvido'), 0),
        1
      ) AS reopen_rate_pct
    FROM rel_base
    GROUP BY user_id
  ),
  csat_base AS (
    SELECT
      cr.enviado_por AS user_id,
      cr.score
    FROM public.csat_response cr
    JOIN roster r ON r.user_id = cr.enviado_por
    WHERE cr.company_id = _company_id
      AND cr.enviado_por IS NOT NULL
      AND cr.score IS NOT NULL
      AND coalesce(cr.respondido_em, cr.created_at) >= _from
      AND coalesce(cr.respondido_em, cr.created_at) <= _to
  ),
  csat_agg AS (
    SELECT
      user_id,
      count(*)::int AS csat_responses_count,
      round(avg(score)::numeric, 2) AS csat_avg,
      round(100.0 * count(*) FILTER (WHERE score >= 4) / nullif(count(*), 0), 1) AS csat_promoters_pct,
      round(100.0 * count(*) FILTER (WHERE score <= 2) / nullif(count(*), 0), 1) AS dsat_rate_pct
    FROM csat_base
    GROUP BY user_id
  ),
  stage_closures AS (
    SELECT
      coalesce(c.owner_id, h.moved_by) AS user_id,
      count(DISTINCT h.card_id) FILTER (WHERE s.tipo = 'ganho')::int AS won_count,
      count(DISTINCT h.card_id) FILTER (WHERE s.tipo = 'perda')::int AS lost_count
    FROM public.crm_card_stage_history h
    JOIN public.crm_stage s ON s.id = h.stage_to AND s.company_id = _company_id
    LEFT JOIN public.crm_cards c ON c.id = h.card_id AND c.company_id = _company_id
    WHERE h.company_id = _company_id
      AND h.created_at >= _from
      AND h.created_at <= _to
      AND s.tipo IN ('ganho', 'perda')
    GROUP BY coalesce(c.owner_id, h.moved_by)
  ),
  sales_agg AS (
    SELECT
      v.owner_id AS user_id,
      count(*)::int AS sales_count,
      coalesce(sum(v.valor_cents), 0)::bigint AS revenue_cents
    FROM public.crm_venda v
    WHERE v.company_id = _company_id
      AND v.owner_id IS NOT NULL
      AND v.vendido_em >= _from
      AND v.vendido_em <= _to
    GROUP BY v.owner_id
  ),
  goals_agg AS (
    SELECT
      g.user_id,
      coalesce(g.value_cents, 0)::bigint AS goal_cents
    FROM public.crm_goals g
    WHERE g.company_id = _company_id
      AND g.year_month = _year_month
  ),
  global_kpis AS (
    SELECT
      (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY frt_sec))::int FROM frt_rows) AS frt_median_sec,
      (SELECT round(100.0 * count(*) FILTER (WHERE within_24h) / nullif(count(*), 0), 1) FROM frt_rows) AS meta_24h_compliance_pct,
      (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY tmr_sec))::int FROM tmr_rows) AS tmr_median_sec,
      (SELECT round(100.0 * count(*) FILTER (WHERE situacao = 'resolvido' AND NOT reopened_48h) / nullif(count(*) FILTER (WHERE situacao = 'resolvido'), 0), 1) FROM rel_base) AS fcr_rate_pct,
      (SELECT round(avg(score)::numeric, 2) FROM csat_base) AS csat_avg,
      (SELECT round(100.0 * count(*) FILTER (WHERE score <= 2) / nullif(count(*), 0), 1) FROM csat_base) AS dsat_rate_pct
  ),
  assembled AS (
    SELECT
      r.user_id,
      r.nome,
      r.avatar_url,
      r.role,
      r.ativo,
      r.department_name,
      r.max_chats,
      r.is_in_distribution,
      r.last_seen_at,
      CASE
        WHEN greatest(coalesce(r.last_seen_at, 'epoch'::timestamptz), coalesce(ma.last_msg_at, 'epoch'::timestamptz)) >= now() - interval '10 minutes' THEN 'online'
        WHEN greatest(coalesce(r.last_seen_at, 'epoch'::timestamptz), coalesce(ma.last_msg_at, 'epoch'::timestamptz)) >= now() - interval '2 hours' THEN 'away'
        ELSE 'offline'
      END AS presence_status,
      coalesce(ma.chats_handled, 0) AS chats_handled_count,
      coalesce(ma.messages_sent, 0) AS messages_sent_count,
      CASE
        WHEN coalesce(ma.chats_handled, 0) > 0
          THEN round(ma.messages_sent::numeric / ma.chats_handled, 1)
        ELSE NULL
      END AS touches_per_resolution_avg,
      fa.frt_median_sec,
      fa.frt_p90_sec,
      fa.frt_avg_sec,
      coalesce(fa.frt_n, 0) AS frt_sample_size,
      ta.tmr_median_sec,
      ta.tmr_p90_sec,
      coalesce(ta.tmr_n, 0) AS tmr_sample_size,
      fa.meta_24h_compliance_pct,
      coalesce(lc.meta_24h_at_risk_count, 0) AS meta_24h_at_risk_count,
      ha.handoff_pickup_sec,
      coalesce(ha.handoff_n, 0) AS ai_handoff_sample_size,
      coalesce(ra.resolved_count, 0) AS resolved_count,
      ra.aht_median_sec,
      ra.fcr_rate_pct,
      ra.reopen_rate_pct,
      coalesce(tr.transfers_out_count, 0) AS transfers_out_count,
      coalesce(lc.open_chats_count, 0) AS open_chats_count,
      coalesce(lc.unanswered_count, 0) AS unanswered_count,
      lc.oldest_wait_min,
      CASE
        WHEN r.max_chats > 0
          THEN round(100.0 * coalesce(lc.open_chats_count, 0) / r.max_chats, 1)
        ELSE NULL
      END AS occupancy_pct,
      coalesce(lc.sla_breached_count, 0) AS sla_breached_count,
      CASE
        WHEN coalesce(lc.sla_tracked_count, 0) > 0
          THEN round(100.0 * (lc.sla_tracked_count - lc.sla_breached_count) / lc.sla_tracked_count, 1)
        ELSE NULL
      END AS sla_attainment_pct,
      ca.csat_avg,
      ca.csat_promoters_pct,
      ca.dsat_rate_pct,
      coalesce(ca.csat_responses_count, 0) AS csat_responses_count,
      coalesce(sc.won_count, 0) AS won_count,
      coalesce(sc.lost_count, 0) AS lost_count,
      CASE
        WHEN (coalesce(sc.won_count, 0) + coalesce(sc.lost_count, 0)) > 0
          THEN round(100.0 * coalesce(sc.won_count, 0) / (coalesce(sc.won_count, 0) + coalesce(sc.lost_count, 0)), 1)
        ELSE NULL
      END AS close_rate_pct,
      coalesce(sa.revenue_cents, 0)::bigint AS revenue_cents,
      CASE
        WHEN coalesce(sa.sales_count, 0) > 0
          THEN round(sa.revenue_cents::numeric / sa.sales_count)::bigint
        ELSE NULL
      END AS avg_ticket_cents,
      coalesce(ga.goal_cents, 0)::bigint AS goal_cents,
      CASE
        WHEN coalesce(ga.goal_cents, 0) > 0
          THEN round(100.0 * coalesce(sa.revenue_cents, 0) / ga.goal_cents, 1)
        ELSE NULL
      END AS goal_attainment_pct
    FROM roster r
    LEFT JOIN msg_activity ma ON ma.user_id = r.user_id
    LEFT JOIN frt_agg fa ON fa.user_id = r.user_id
    LEFT JOIN tmr_agg ta ON ta.user_id = r.user_id
    LEFT JOIN handoff_agg ha ON ha.user_id = r.user_id
    LEFT JOIN live_cards lc ON lc.user_id = r.user_id
    LEFT JOIN transfers_agg tr ON tr.user_id = r.user_id
    LEFT JOIN rel_agg ra ON ra.user_id = r.user_id
    LEFT JOIN csat_agg ca ON ca.user_id = r.user_id
    LEFT JOIN stage_closures sc ON sc.user_id = r.user_id
    LEFT JOIN sales_agg sa ON sa.user_id = r.user_id
    LEFT JOIN goals_agg ga ON ga.user_id = r.user_id
  )
  SELECT
    coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.chats_handled_count DESC, a.nome ASC), '[]'::jsonb),
    jsonb_build_object(
      'agents_count', count(*)::int,
      'online_count', count(*) FILTER (WHERE a.presence_status = 'online')::int,
      'chats_handled_total', coalesce(sum(a.chats_handled_count), 0)::int,
      'open_chats_total', coalesce(sum(a.open_chats_count), 0)::int,
      'unanswered_total', coalesce(sum(a.unanswered_count), 0)::int,
      'meta_24h_at_risk_total', coalesce(sum(a.meta_24h_at_risk_count), 0)::int,
      'frt_median_sec', (SELECT frt_median_sec FROM global_kpis),
      'tmr_median_sec', (SELECT tmr_median_sec FROM global_kpis),
      'fcr_rate_pct', (SELECT fcr_rate_pct FROM global_kpis),
      'meta_24h_compliance_pct', (SELECT meta_24h_compliance_pct FROM global_kpis),
      'csat_avg', (SELECT csat_avg FROM global_kpis),
      'dsat_rate_pct', (SELECT dsat_rate_pct FROM global_kpis),
      'occupancy_pct', CASE WHEN sum(a.max_chats) > 0 THEN round(100.0 * sum(a.open_chats_count) / sum(a.max_chats), 1) ELSE NULL END,
      'won_total', coalesce(sum(a.won_count), 0)::int,
      'lost_total', coalesce(sum(a.lost_count), 0)::int,
      'revenue_cents_total', coalesce(sum(a.revenue_cents), 0)::bigint,
      'goal_cents_total', coalesce(sum(a.goal_cents), 0)::bigint
    )
  INTO _agents, _summary
  FROM assembled a;

  RETURN jsonb_build_object(
    'schema_version', '1.1',
    'meta', jsonb_build_object(
      'from_iso', _from,
      'to_iso', _to,
      'currency', _currency,
      'business_hours_applied', false,
      'generated_at', now()
    ),
    'summary', _summary,
    'agents', _agents
  );
END;
$$;

-- ============================================================================
-- 2) RPC: public.agent_performance_scorecard
-- ============================================================================
CREATE OR REPLACE FUNCTION public.agent_performance_scorecard(
  _company_id uuid,
  _user_id uuid,
  _from timestamptz,
  _to timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  _daily jsonb := '[]'::jsonb;
  _channels jsonb := '[]'::jsonb;
  _risk_chats jsonb := '[]'::jsonb;
  _recent_dsat jsonb := '[]'::jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.day ASC), '[]'::jsonb)
  INTO _daily
  FROM (
    SELECT
      to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
      count(DISTINCT m.numero)::int AS chats_handled,
      count(*)::int AS messages_sent
    FROM public.mensagens m
    WHERE m.company_id = _company_id
      AND m.user_id = _user_id
      AND m.direcao = 'saida'
      AND m.autor IN ('humano', 'atendente')
      AND m.created_at >= _from
      AND m.created_at <= _to
    GROUP BY 1
  ) d;

  SELECT coalesce(jsonb_agg(to_jsonb(ch) ORDER BY ch.chats_handled DESC), '[]'::jsonb)
  INTO _channels
  FROM (
    SELECT
      CASE
        WHEN lower(coalesce(m.provider, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
        WHEN lower(coalesce(m.provider, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
        WHEN lower(coalesce(m.provider, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
        ELSE lower(coalesce(m.provider, 'whatsapp'))
      END AS channel,
      count(DISTINCT m.numero)::int AS chats_handled,
      count(*)::int AS messages_sent
    FROM public.mensagens m
    WHERE m.company_id = _company_id
      AND m.user_id = _user_id
      AND m.direcao = 'saida'
      AND m.autor IN ('humano', 'atendente')
      AND m.created_at >= _from
      AND m.created_at <= _to
    GROUP BY 1
  ) ch;

  SELECT coalesce(jsonb_agg(to_jsonb(rc)), '[]'::jsonb)
  INTO _risk_chats
  FROM (
    SELECT
      c.id AS card_id,
      c.numero,
      coalesce(nullif(btrim(c.nome), ''), c.numero) AS contact_name,
      CASE
        WHEN lower(coalesce(c.canal_chat, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
        WHEN lower(coalesce(c.canal_chat, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
        WHEN lower(coalesce(c.canal_chat, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
        ELSE lower(coalesce(c.canal_chat, 'whatsapp'))
      END AS channel,
      s.nome AS stage_name,
      floor(extract(epoch FROM (now() - c.ultima_em)) / 60.0)::int AS wait_min,
      CASE
        WHEN (now() - c.ultima_em) BETWEEN interval '20 hours' AND interval '24 hours' THEN 'meta_24h_risk'
        WHEN coalesce(s.sla_horas, 0) > 0 AND (now() - c.ultima_em) > make_interval(hours => s.sla_horas) THEN 'sla_breached'
        ELSE 'unanswered'
      END AS risk_type
    FROM public.crm_cards c
    LEFT JOIN public.crm_stage s ON s.id = c.stage_id
    WHERE c.company_id = _company_id
      AND c.owner_id = _user_id
      AND c.ultima_direcao = 'entrada'
      AND c.ultima_em IS NOT NULL
      AND coalesce(s.tipo::text, 'normal') NOT IN ('ganho', 'perda')
    ORDER BY c.ultima_em ASC
    LIMIT 15
  ) rc;

  SELECT coalesce(jsonb_agg(to_jsonb(ds)), '[]'::jsonb)
  INTO _recent_dsat
  FROM (
    SELECT
      cr.id,
      cr.numero,
      coalesce(nullif(btrim(cr.contato_nome), ''), cr.numero) AS contact_name,
      cr.score,
      cr.comentario AS comment,
      CASE
        WHEN lower(coalesce(cr.canal, 'whatsapp')) IN ('dapi', 'dapi_official', 'oficial_meta', 'whatsapp') THEN 'whatsapp'
        WHEN lower(coalesce(cr.canal, '')) IN ('meta_instagram', 'instagram') THEN 'instagram'
        WHEN lower(coalesce(cr.canal, '')) IN ('meta_messenger', 'messenger') THEN 'messenger'
        ELSE lower(coalesce(cr.canal, 'whatsapp'))
      END AS channel,
      coalesce(cr.respondido_em, cr.created_at) AS responded_at
    FROM public.csat_response cr
    WHERE cr.company_id = _company_id
      AND cr.enviado_por = _user_id
      AND cr.score IS NOT NULL
      AND cr.score <= 2
      AND coalesce(cr.respondido_em, cr.created_at) >= _from
      AND coalesce(cr.respondido_em, cr.created_at) <= _to
    ORDER BY coalesce(cr.respondido_em, cr.created_at) DESC
    LIMIT 10
  ) ds;

  RETURN jsonb_build_object(
    'schema_version', '1.1',
    'user_id', _user_id,
    'daily_series', _daily,
    'channel_breakdown', _channels,
    'risk_chats', _risk_chats,
    'recent_dsat', _recent_dsat
  );
END;
$$;

REVOKE ALL ON FUNCTION public.team_performance_summary(uuid, timestamptz, timestamptz, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_performance_summary(uuid, timestamptz, timestamptz, uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.agent_performance_scorecard(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_performance_scorecard(uuid, uuid, timestamptz, timestamptz) TO service_role;


-- ----------------------------------------------------------------------------
-- PARTE 2: Soporte nativo de Archivar conversaciones (public.crm_cards.archived_at)
-- ----------------------------------------------------------------------------
ALTER TABLE public.crm_cards
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_crm_cards_company_active_ultima
  ON public.crm_cards (company_id, ultima_em DESC NULLS LAST, id DESC)
  WHERE archived_at IS NULL AND ultima_em IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_crm_cards_company_archived
  ON public.crm_cards (company_id, archived_at DESC)
  WHERE archived_at IS NOT NULL;

-- Auto-desarchivar un chat si el cliente envia un mensaje nuevo (comportamiento WhatsApp)
CREATE OR REPLACE FUNCTION public.fn_crm_cards_unarchive_on_inbound()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.archived_at IS NOT NULL
     AND NEW.archived_at IS NOT DISTINCT FROM OLD.archived_at
     AND NEW.ultima_direcao = 'entrada'
     AND NEW.ultima_em IS DISTINCT FROM OLD.ultima_em THEN
    NEW.archived_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_cards_unarchive_on_inbound ON public.crm_cards;
CREATE TRIGGER trg_crm_cards_unarchive_on_inbound
  BEFORE UPDATE ON public.crm_cards
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_crm_cards_unarchive_on_inbound();

-- ----------------------------------------------------------------------------
-- PARTE 3: RPC public.dashboard_crm_summary (agregacion en PostgreSQL)
-- Reemplaza descargas paginadas de hasta 50,000 crm_cards + 20,000 mensagens.
-- Solo ejecutable por service_role desde server fn autenticada con RLS verificado.
-- ----------------------------------------------------------------------------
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
SET search_path = public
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

  -- 1) Agregaciones sobre crm_cards
  WITH base_cards AS (
    SELECT
      c.id,
      c.numero,
      c.stage_id,
      coalesce(c.valor, 0)::numeric AS valor,
      coalesce(nullif(btrim(c.origem), ''), 'Não informado') AS origem_clean,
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
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND coalesce(s.tipo::text, 'normal') <> 'perda'
    GROUP BY s.id, s.nome, s.ordem
  ) sc;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', name, 'value', cnt)), '[]'::jsonb)
  INTO _sources
  FROM (
    SELECT
      coalesce(nullif(btrim(c.origem), ''), 'Não informado') AS name,
      count(*)::int AS cnt
    FROM public.crm_cards c
    WHERE c.company_id = _company_id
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
      AND c.owner_id IS NOT NULL
      AND (_owner_id IS NULL OR c.owner_id = _owner_id)
      AND coalesce(s.tipo::text, 'normal') NOT IN ('ganho', 'perda')
    GROUP BY c.owner_id
  ) alu;

  -- 2) Ventas (crm_venda)
  SELECT jsonb_build_object(
    'revenueWon', coalesce(sum(coalesce(v.valor_cents, 0)) / 100.0, 0),
    'salesCount', count(*)::int
  )
  INTO _sales_summary
  FROM public.crm_venda v
  WHERE v.company_id = _company_id
    AND (_owner_id IS NULL OR v.owner_id = _owner_id)
    AND v.vendido_em >= _start
    AND (_end IS NULL OR v.vendido_em <= _end);

  SELECT coalesce(jsonb_object_agg(day_key, val), '{}'::jsonb)
  INTO _revenue_by_day
  FROM (
    SELECT
      to_char(v.vendido_em AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
      sum(coalesce(v.valor_cents, 0)) / 100.0 AS val
    FROM public.crm_venda v
    WHERE v.company_id = _company_id
      AND (_owner_id IS NULL OR v.owner_id = _owner_id)
      AND v.vendido_em >= _start
      AND (_end IS NULL OR v.vendido_em <= _end)
      AND v.vendido_em IS NOT NULL
    GROUP BY 1
  ) rbd;

  SELECT coalesce(jsonb_agg(jsonb_build_object('owner_id', owner_id, 'value', cnt)), '[]'::jsonb)
  INTO _owner_wins
  FROM (
    SELECT v.owner_id, count(*)::int AS cnt
    FROM public.crm_venda v
    WHERE v.company_id = _company_id
      AND v.owner_id IS NOT NULL
      AND (_owner_id IS NULL OR v.owner_id = _owner_id)
      AND v.vendido_em >= _start
      AND (_end IS NULL OR v.vendido_em <= _end)
    GROUP BY v.owner_id
    ORDER BY cnt DESC
    LIMIT 6
  ) ow;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', item_name, 'value', val)), '[]'::jsonb)
  INTO _sales_by_item
  FROM (
    SELECT
      coalesce(nullif(btrim(v.item_nome), ''), 'Outros') AS item_name,
      sum(coalesce(v.valor_cents, 0)) / 100.0 AS val
    FROM public.crm_venda v
    WHERE v.company_id = _company_id
      AND (_owner_id IS NULL OR v.owner_id = _owner_id)
      AND v.vendido_em >= _start
      AND (_end IS NULL OR v.vendido_em <= _end)
    GROUP BY 1
    ORDER BY val DESC
    LIMIT 10
  ) sbi;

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
