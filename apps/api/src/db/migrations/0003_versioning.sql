-- 3.6 Prompt, Schema, and Provider Versioning on analysis_runs
ALTER TABLE analysis_runs
  ADD COLUMN IF NOT EXISTS output_schema_version TEXT NOT NULL DEFAULT 'p3-schema-v1',
  ADD COLUMN IF NOT EXISTS provider TEXT;
