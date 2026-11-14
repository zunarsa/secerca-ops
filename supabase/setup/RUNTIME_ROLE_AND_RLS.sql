-- This role is intentionally created without LOGIN or a password.
-- After applying migrations, run in Supabase SQL Editor:
-- ALTER ROLE secerca_app LOGIN PASSWORD 'PASTE_A_NEW_RANDOM_PASSWORD_HERE';
-- Never commit the real password; store it only in Cloudflare Hyperdrive.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'secerca_app') THEN
    CREATE ROLE secerca_app NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

ALTER ROLE secerca_app NOINHERIT NOBYPASSRLS;
-- LOGIN intentionally remains disabled until the operator sets its password out-of-band.
GRANT USAGE ON SCHEMA public TO secerca_app;
GRANT USAGE ON TYPE public.user_role, public.employee_role TO secerca_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO secerca_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO secerca_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO secerca_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO secerca_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;

DO $$
DECLARE
  table_name text;
  app_tables text[] := ARRAY[
    'users', 'branches', 'employees', 'employee_branches', 'attendance',
    'inventory_items', 'stock_counts', 'daily_transactions', 'expenses',
    'activity', 'local_credentials', 'local_sessions', 'local_login_attempts'
  ];
BEGIN
  FOREACH table_name IN ARRAY app_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY secerca_app_full_access ON public.%I FOR ALL TO secerca_app USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END
$$;
