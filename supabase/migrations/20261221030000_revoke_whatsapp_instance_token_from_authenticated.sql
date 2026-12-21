-- ============================================================================
-- Migration #41: Revocar acceso a public.whatsapp_instances.instance_token
-- para roles authenticated y anon (manteniendo acceso total a service_role).
-- En PostgreSQL un REVOKE de columna sobre un GRANT de tabla es NO-OP;
-- por eso revocamos SELECT/INSERT/UPDATE a nivel de tabla y concedemos solo
-- las 28 columnas no sensibles a authenticated.
-- ============================================================================

REVOKE SELECT, INSERT, UPDATE ON public.whatsapp_instances FROM authenticated, anon;

GRANT SELECT (
  id,
  company_id,
  user_id,
  instance_name,
  display_name,
  numero,
  provider,
  provider_type,
  external_connection_id,
  phone_number_id,
  waba_id,
  status,
  paused,
  messaging_tier,
  webhook_token,
  webhook_configured_at,
  last_state_at,
  last_checked_at,
  billing_status,
  paddle_subscription_item_id,
  monthly_price_cents,
  meta_dataset_id,
  coexistence_enabled,
  coexistence_synced_at,
  last_phone_activity_at,
  messaging_account_id,
  created_at,
  updated_at
) ON public.whatsapp_instances TO authenticated;

GRANT INSERT (
  id,
  company_id,
  user_id,
  instance_name,
  display_name,
  numero,
  provider,
  provider_type,
  external_connection_id,
  phone_number_id,
  waba_id,
  status,
  paused,
  messaging_tier,
  webhook_token,
  webhook_configured_at,
  last_state_at,
  last_checked_at,
  billing_status,
  paddle_subscription_item_id,
  monthly_price_cents,
  meta_dataset_id,
  coexistence_enabled,
  coexistence_synced_at,
  last_phone_activity_at,
  messaging_account_id,
  created_at,
  updated_at
) ON public.whatsapp_instances TO authenticated;

GRANT UPDATE (
  company_id,
  user_id,
  instance_name,
  display_name,
  numero,
  provider,
  provider_type,
  external_connection_id,
  phone_number_id,
  waba_id,
  status,
  paused,
  messaging_tier,
  webhook_token,
  webhook_configured_at,
  last_state_at,
  last_checked_at,
  billing_status,
  paddle_subscription_item_id,
  monthly_price_cents,
  meta_dataset_id,
  coexistence_enabled,
  coexistence_synced_at,
  last_phone_activity_at,
  messaging_account_id,
  updated_at
) ON public.whatsapp_instances TO authenticated;

GRANT ALL ON public.whatsapp_instances TO service_role;
