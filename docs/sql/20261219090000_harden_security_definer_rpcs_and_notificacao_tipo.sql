-- Migración #36: Auditoría Profunda #2 (S1 + A1 + extras push_notificacao)
-- 1) Revoca EXECUTE de PUBLIC/anon/authenticated y fija search_path = 'public', 'pg_temp'
--    en RPCs SECURITY DEFINER administrativas/internas verificadas en VPS.
-- 2) Amplía notificacao_tipo_check para cubrir todos los _tipo reales usados por src/.

-- 1. Hardening S1 (6 RPCs expuestas a authenticated + 3 ya service_role sin pg_temp)
REVOKE ALL ON FUNCTION public.fin_enable_for_company(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fin_enable_for_company(uuid, boolean) TO service_role;
ALTER FUNCTION public.fin_enable_for_company(uuid, boolean) SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.get_infra_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_infra_stats() TO service_role;
ALTER FUNCTION public.get_infra_stats() SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.gerar_notificacoes_agendamento() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gerar_notificacoes_agendamento() TO service_role;
ALTER FUNCTION public.gerar_notificacoes_agendamento() SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.seed_fin_categorias(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_fin_categorias(uuid) TO service_role;
ALTER FUNCTION public.seed_fin_categorias(uuid) SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.seed_fixed_agents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_fixed_agents(uuid) TO service_role;
ALTER FUNCTION public.seed_fixed_agents(uuid) SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.seed_pipelines_for_company(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_pipelines_for_company(uuid) TO service_role;
ALTER FUNCTION public.seed_pipelines_for_company(uuid) SET search_path = 'public', 'pg_temp';

-- Endurecer también search_path en las 3 RPCs ya restringidas a service_role
REVOKE ALL ON FUNCTION public.topup_plan_credits(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.topup_plan_credits(uuid, text) TO service_role;
ALTER FUNCTION public.topup_plan_credits(uuid, text) SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.consume_ai_credit(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_credit(uuid, text) TO service_role;
ALTER FUNCTION public.consume_ai_credit(uuid, text) SET search_path = 'public', 'pg_temp';

REVOKE ALL ON FUNCTION public.provision_company_atomic(uuid, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_company_atomic(uuid, text, text, timestamptz, text) TO service_role;
ALTER FUNCTION public.provision_company_atomic(uuid, text, text, timestamptz, text) SET search_path = 'public', 'pg_temp';

-- 2. Ampliar notificacao_tipo_check (A1 + 4 callers adicionales detectados en auditoría)
ALTER TABLE public.notificacao
  DROP CONSTRAINT IF EXISTS notificacao_tipo_check;

ALTER TABLE public.notificacao
  ADD CONSTRAINT notificacao_tipo_check
  CHECK (
    tipo = ANY (
      ARRAY[
        'geral'::text,
        'lead_novo'::text,
        'conexao_caiu'::text,
        'campanha_finalizada'::text,
        'chamado_respondido'::text,
        'agendamento_proximo'::text,
        'comentario_meta'::text,
        'mencion_meta'::text,
        'reacao_meta'::text,
        'mencao_nota'::text,
        'automacao_alerta'::text,
        'cobranca'::text,
        'csat_nota_baixa'::text,
        'olist'::text,
        'conexao'::text
      ]
    )
  );
