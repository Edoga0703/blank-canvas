-- =============================================================================
-- Ola 3 / P7 (#52): Revogar EXECUTE de PUBLIC/anon/authenticated em RPCs
-- SECURITY DEFINER internas que só devem ser invocadas por service_role.
--
-- Verificado em produção (2026-12-23):
-- - 100% dos callers em src/ usam supabaseAdmin (service_role).
-- - push_notificacao não validava has_company_access(_company_id), permitindo
--   injeção cross-tenant de notificações via PostgREST por qualquer authenticated.
-- - automation_start_execution, automation_claim_conversation e
--   automation_resume_waiting são exclusivas do motor server-side.
-- - email_queue_wake é interna de fila de e-mail.
--
-- NOTA DE DEPLOY (Supabase self-hosted): executar como supabase_admin (owner)
-- e validar has_function_privilege('anon'/'authenticated', oid, 'EXECUTE') = f.
-- =============================================================================

REVOKE ALL ON FUNCTION public.push_notificacao(uuid, text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_notificacao(uuid, text, text, text, text, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.automation_claim_conversation(uuid, uuid, text, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_claim_conversation(uuid, uuid, text, uuid, uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.automation_resume_waiting(uuid, uuid, text, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_resume_waiting(uuid, uuid, text, text, text, jsonb, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.automation_start_execution(uuid, uuid, uuid, uuid, text, text, text, uuid, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_start_execution(uuid, uuid, uuid, uuid, text, text, text, uuid, text, uuid, text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.email_queue_wake() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_queue_wake() TO service_role;
