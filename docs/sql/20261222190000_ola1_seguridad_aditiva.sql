-- Migración #46: Ola 1 Seguridad — parte aditiva (SEC-001, SEC-023, ARQ-033)
-- Gemela idéntica en supabase/migrations/ y docs/sql/.
-- Aplicar ANTES de publicar la app con los bloques 5.3-5.5 y 3.2.

-- SEC-001: capturar el app-scoped user_id de Meta al conectar.
-- Hoy ninguna columna lo guarda; sin esto el borrado/desautorización
-- no puede encontrar las conexiones de Facebook Login existentes.
ALTER TABLE public.whatsapp_instances ADD COLUMN IF NOT EXISTS meta_app_user_id text;
CREATE INDEX IF NOT EXISTS idx_whatsapp_instances_meta_app_user_id
  ON public.whatsapp_instances (meta_app_user_id) WHERE meta_app_user_id IS NOT NULL;

-- SEC-001: credentials solo existía vía docs/sql (20261111050000);
-- en instalación fresca el update de 5.1/5.2 fallaría entero.
ALTER TABLE public.meta_social_accounts ADD COLUMN IF NOT EXISTS credentials jsonb NOT NULL DEFAULT '{}'::jsonb;

-- SEC-001: social_account_credentials tampoco estaba en supabase/migrations.
CREATE TABLE IF NOT EXISTS public.social_account_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.company(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.meta_social_accounts(id) ON DELETE CASCADE,
  credentials jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id)
);
ALTER TABLE public.social_account_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.social_account_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.social_account_credentials TO service_role;

-- SEC-023: reserva atómica del welcome. 'pendente' ya es el default
-- de la tabla y hoy nadie lo inserta. Pre-chequeo de duplicados en §10:
-- si hay duplicados históricos, el índice no se crea hasta resolverlos.
CREATE UNIQUE INDEX IF NOT EXISTS uq_signup_welcome_user_claim
  ON public.signup_welcome_log (user_id)
  WHERE status IN ('pendente', 'enviado') AND user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_signup_welcome_telefone_claim
  ON public.signup_welcome_log (telefone)
  WHERE status IN ('pendente', 'enviado') AND telefone IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'signup_welcome_log_status_chk') THEN
    ALTER TABLE public.signup_welcome_log
      ADD CONSTRAINT signup_welcome_log_status_chk
      CHECK (status IN ('pendente','enviado','falha','invalido','desativado','bloqueado')) NOT VALID;
  END IF;
END $$;
-- Tras verificar DISTINCT status sin valores fuera de la lista (§10):
-- ALTER TABLE public.signup_welcome_log VALIDATE CONSTRAINT signup_welcome_log_status_chk;

-- ARQ-033: el DEFAULT real trae 11 scopes con chats:send
-- (20261219070000_mcp_gateway_api_tokens_and_rate_limit.sql:10-15).
-- Vacío = fail-closed para cualquier insert directo por SQL.
ALTER TABLE public.api_token
  ALTER COLUMN scopes SET DEFAULT '{}'::text[];

-- SEC-016: un phone_number_id no puede pertenecer a dos instancias/empresas.
-- Pre-chequeo de duplicados (global, todos los providers) antes de aplicar.
CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_instances_phone_number_id
  ON public.whatsapp_instances (phone_number_id)
  WHERE phone_number_id IS NOT NULL AND phone_number_id <> '';
