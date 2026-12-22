-- Migración #44: Registro auditable de solicitudes de eliminación y desautorización Meta (App Review Compliance)
CREATE TABLE IF NOT EXISTS public.meta_data_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  confirmation_code text NOT NULL UNIQUE,
  meta_user_id_hash text NOT NULL,
  request_type text NOT NULL DEFAULT 'data_deletion' CHECK (request_type IN ('data_deletion', 'deauthorize')),
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  affected_instances integer NOT NULL DEFAULT 0,
  affected_social_accounts integer NOT NULL DEFAULT 0,
  notes text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_meta_data_deletion_code
  ON public.meta_data_deletion_requests (confirmation_code);

CREATE INDEX IF NOT EXISTS idx_meta_data_deletion_user_hash
  ON public.meta_data_deletion_requests (meta_user_id_hash);

ALTER TABLE public.meta_data_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Solo service_role puede leer/escribir registros de solicitudes Meta
REVOKE ALL ON public.meta_data_deletion_requests FROM anon, authenticated;
