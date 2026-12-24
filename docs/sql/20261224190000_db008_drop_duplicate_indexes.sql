-- 20261224190000_db008_drop_duplicate_indexes.sql
-- DB-008: Eliminar 4 índices btree exactamente duplicados por constraints UNIQUE existentes.
-- CERO cambios sobre public.mensagens. CERO pérdida de datos ni impacto funcional.

BEGIN;

-- Duplicado exacto de campaign_blocklist_company_id_numero_key (company_id, numero)
DROP INDEX IF EXISTS public.idx_campaign_blocklist_company_numero;

-- Duplicado exacto de campaign_optout_company_id_numero_key (company_id, numero)
DROP INDEX IF EXISTS public.idx_campaign_optout_company_numero;

-- Duplicado exacto de inbound_webhook_token_key (token)
DROP INDEX IF EXISTS public.idx_inbound_webhook_token;

-- Duplicado exacto de suppressed_emails_email_key (email)
DROP INDEX IF EXISTS public.idx_suppressed_emails_email;

COMMIT;
