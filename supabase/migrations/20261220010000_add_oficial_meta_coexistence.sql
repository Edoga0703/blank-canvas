-- Migración #37: Habilitar 'oficial_meta' en whatsapp_instances.provider y company.wa_provider + campos de Coexistencia
ALTER TABLE public.whatsapp_instances
  DROP CONSTRAINT IF EXISTS whatsapp_instances_provider_check;

ALTER TABLE public.whatsapp_instances
  ADD CONSTRAINT whatsapp_instances_provider_check CHECK (
    provider IS NULL OR provider = ANY (ARRAY[
      'evolution'::text,
      'uazapi'::text,
      'lovable_whatsapp'::text,
      'dapi'::text,
      'dapi_official'::text,
      'oficial_meta'::text,
      'meta_instagram'::text,
      'meta_messenger'::text,
      'telegram'::text
    ])
  );

ALTER TABLE public.company
  DROP CONSTRAINT IF EXISTS company_wa_provider_check;

ALTER TABLE public.company
  ADD CONSTRAINT company_wa_provider_check CHECK (
    wa_provider IS NULL OR wa_provider = ANY (ARRAY[
      'evolution'::text,
      'uazapi'::text,
      'lovable_whatsapp'::text,
      'dapi'::text,
      'dapi_official'::text,
      'oficial_meta'::text
    ])
  );

ALTER TABLE public.whatsapp_instances
  ADD COLUMN IF NOT EXISTS coexistence_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS coexistence_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_phone_activity_at timestamptz,
  ADD COLUMN IF NOT EXISTS messaging_account_id text;

CREATE INDEX IF NOT EXISTS idx_whatsapp_instances_phone_number_id
  ON public.whatsapp_instances (phone_number_id)
  WHERE phone_number_id IS NOT NULL;
