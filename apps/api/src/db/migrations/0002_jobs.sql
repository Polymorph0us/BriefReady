-- 3.1 Durable Background Jobs table
CREATE TABLE IF NOT EXISTS analysis_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  pipeline_version TEXT NOT NULL,
  job_type TEXT NOT NULL DEFAULT 'analyze_source' CHECK (job_type IN ('analyze_source', 'reverify_project')),
  state TEXT NOT NULL DEFAULT 'QUEUED' CHECK (state IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'RETRYING', 'DEAD_LETTER', 'CANCELLED')),
  current_stage TEXT CHECK (current_stage IN ('segment', 'extract', 'verify', 'map_slots', 'detect_conflicts', 'draft_questions')),
  attempt INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  idempotency_key TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
  pgboss_job_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS analysis_jobs_source_pipeline_uniq
  ON analysis_jobs (source_id, pipeline_version)
  WHERE state <> 'CANCELLED';

ALTER TABLE analysis_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analysis_jobs_org_isolation ON analysis_jobs;
CREATE POLICY analysis_jobs_org_isolation ON analysis_jobs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'briefready_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE analysis_jobs TO briefready_app;
  END IF;
END
$$;
