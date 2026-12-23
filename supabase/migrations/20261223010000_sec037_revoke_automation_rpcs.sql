-- =============================================================================
-- SEC-037 (P0): Revogar EXECUTE de PUBLIC/anon/authenticated em RPCs
-- SECURITY DEFINER do motor de automações criadas em v22a/v23a.
--
-- Invocadores legítimos: apenas service_role (supabaseAdmin em
-- src/lib/automations/queue.server.ts e rotinas administrativas/crons).
-- Sem este REVOKE, qualquer cliente anon/authenticated via PostgREST RPC
-- pode ler payloads de automation_jobs cross-tenant, sequestrar leases ou
-- disparar rollup global (DoS CPU/IO).
-- =============================================================================

REVOKE ALL ON FUNCTION public.claim_automation_jobs_fair(text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_automation_jobs_fair(text, integer, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.rollup_automation_node_daily_stats(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rollup_automation_node_daily_stats(date) TO service_role;
