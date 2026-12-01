-- Migration #21: P1 Security hardening - view security_invoker, app_user_connections RLS, storage_accounts column revokes & meta_* defense in depth
BEGIN;

-- 1. Vista company_social_accounts: forzar security_invoker para respetar RLS de meta_social_accounts y cerrar acceso anon
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'company_social_accounts' AND c.relkind = 'v'
  ) THEN
    EXECUTE 'ALTER VIEW public.company_social_accounts SET (security_invoker = true)';
    EXECUTE 'REVOKE ALL ON public.company_social_accounts FROM anon';
  END IF;
END $$;

-- 2. Tabla app_user_connections (uso exclusivo server-side via supabaseAdmin): habilitar RLS y revocar anon/authenticated
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'app_user_connections' AND c.relkind = 'r'
  ) THEN
    EXECUTE 'ALTER TABLE public.app_user_connections ENABLE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE ALL ON TABLE public.app_user_connections FROM anon, authenticated';

    DROP POLICY IF EXISTS "app_user_connections_deny_client" ON public.app_user_connections;
    CREATE POLICY "app_user_connections_deny_client"
      ON public.app_user_connections
      AS RESTRICTIVE
      FOR ALL
      TO anon, authenticated
      USING (false)
      WITH CHECK (false);

    DROP POLICY IF EXISTS "app_user_connections_service_role_all" ON public.app_user_connections;
    CREATE POLICY "app_user_connections_service_role_all"
      ON public.app_user_connections
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- 3. storage_accounts y storage_pool_settings:
-- En PostgreSQL, REVOKE por columna requiere revocar primero a nivel de tabla y conceder SELECT solo en columnas no sensibles.
DO $$
DECLARE
  safe_cols text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'storage_accounts' AND c.relkind = 'r'
  ) THEN
    EXECUTE 'REVOKE ALL ON TABLE public.storage_accounts FROM anon, authenticated';

    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO safe_cols
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'storage_accounts'
      AND column_name <> ALL (ARRAY['access_key_id', 'secret_access_key', 'google_service_account']);

    IF safe_cols IS NOT NULL THEN
      EXECUTE format('GRANT SELECT (%s) ON TABLE public.storage_accounts TO authenticated', safe_cols);
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'storage_pool_settings' AND c.relkind = 'r'
  ) THEN
    EXECUTE 'REVOKE ALL ON TABLE public.storage_pool_settings FROM anon';
  END IF;
END $$;

-- 4. Tablas meta_*: defensa en profundidad asegurando RLS habilitado y sin privilegios anon
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname LIKE 'meta\_%' ESCAPE '\'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
