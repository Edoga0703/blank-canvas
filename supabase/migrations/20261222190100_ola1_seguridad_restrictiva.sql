-- Migración #47: Ola 1 Seguridad — parte restrictiva (SEC-017, SEC-022)
-- Gemela idéntica en supabase/migrations/ y docs/sql/.
-- Aplicar en la misma ventana, justo después de publicar la app.

-- SEC-017 (cierra P0-5): hoy la migración #41 concede webhook_token en
-- SELECT/INSERT/UPDATE a authenticated. Revocar solo SELECT (plan original)
-- dejaba a un owner/admin asignarse un webhook_token conocido por PostgREST
-- y falsificar webhooks. Writers authenticated reales: solo UPDATE {paused}
-- y dos DELETE; ningún INSERT/UPSERT. Todo lo demás va por service_role.
REVOKE ALL ON public.whatsapp_instances FROM PUBLIC, anon, authenticated;
-- SELECT: las 27 columnas no sensibles (sin webhook_token, instance_token
-- ni meta_app_user_id). Lista verificada por diff contra las 29 reales.
GRANT SELECT (id, company_id, user_id, instance_name, display_name, numero, status, paused,
  provider, provider_type, billing_status, paddle_subscription_item_id, monthly_price_cents,
  waba_id, phone_number_id, messaging_tier, meta_dataset_id, external_connection_id,
  messaging_account_id, webhook_configured_at, last_state_at, last_checked_at,
  coexistence_enabled, coexistence_synced_at, last_phone_activity_at, created_at, updated_at)
  ON public.whatsapp_instances TO authenticated;
-- Sin INSERT/UPDATE/DELETE para authenticated (confirmación Edgar):
-- setWhatsappPaused, disconnectMetaChannel y disconnectTelegram ya escriben
-- vía supabaseAdmin acotado por company_id en esta misma tanda.
GRANT ALL ON public.whatsapp_instances TO service_role;

-- SEC-022: cerrar la escritura directa de tenants en company_plugin.
-- La política existe con ese nombre (FOR ALL owner/admin); quedan la de
-- lectura de miembros y la de super_admin, que son legítimas. La tienda ya
-- escribe vía supabaseAdmin + assertPermission (bloques 2.1-2.3) y billing
-- siempre escribió con cliente admin.
DROP POLICY IF EXISTS company_plugin_admin_manage ON public.company_plugin;
