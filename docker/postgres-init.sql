-- Non-superuser application role with NOBYPASSRLS for strict tenant isolation (2.9)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'briefready_app') THEN
    CREATE ROLE briefready_app WITH LOGIN PASSWORD 'briefready_app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT CONNECT, CREATE ON DATABASE briefready TO briefready_app;
GRANT USAGE ON SCHEMA public TO briefready_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO briefready_app;
