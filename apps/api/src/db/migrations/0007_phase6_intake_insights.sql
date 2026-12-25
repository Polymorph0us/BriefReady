-- Phase 6: Extended Intake and Insights
-- Adds tenant-isolated documents, processing runs, canonical page/paragraph evidence,
-- claim-to-document-evidence links, and analytics indexes.

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  mime_type TEXT NOT NULL,
  sha256_hash TEXT NOT NULL CHECK (length(sha256_hash) = 64),
  storage_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'UPLOADED' CHECK (
    status IN ('UPLOADED', 'VALIDATING', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'DELETED')
  ),
  parser_version TEXT NOT NULL DEFAULT 'p6-parser-v1',
  page_count INTEGER,
  paragraph_count INTEGER,
  error_code TEXT,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS document_processing_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  parser_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('UPLOADED', 'VALIDATING', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'DELETED')
  ),
  page_count INTEGER,
  paragraph_count INTEGER,
  evidence_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS document_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  document_version INTEGER NOT NULL DEFAULT 1,
  source_file_hash TEXT NOT NULL CHECK (length(source_file_hash) = 64),
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
  page_number INTEGER CHECK (page_number IS NULL OR page_number >= 1),
  page_index INTEGER CHECK (page_index IS NULL OR page_index >= 0),
  paragraph_id TEXT,
  heading_path TEXT,
  section_type TEXT NOT NULL CHECK (section_type IN ('page_block', 'paragraph', 'heading', 'table')),
  char_start INTEGER CHECK (char_start IS NULL OR char_start >= 0),
  char_end INTEGER CHECK (char_end IS NULL OR char_end >= 0),
  excerpt TEXT NOT NULL,
  extraction_method TEXT NOT NULL,
  parser_version TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0 CHECK (confidence >= 0 AND confidence <= 1),
  review_status TEXT NOT NULL DEFAULT 'UNREVIEWED' CHECK (review_status IN ('UNREVIEWED', 'VERIFIED', 'REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS claim_document_evidence (
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  claim_id UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  document_evidence_id UUID NOT NULL REFERENCES document_evidence(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (claim_id, document_evidence_id)
);

-- Indexes for document lookup, evidence navigation, and analytics queries
CREATE INDEX IF NOT EXISTS idx_documents_org_project ON documents (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_doc_runs_doc ON document_processing_runs (document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_doc_evidence_doc_page ON document_evidence (document_id, page_number, paragraph_id);
CREATE INDEX IF NOT EXISTS idx_doc_evidence_project ON document_evidence (org_id, project_id);
CREATE INDEX IF NOT EXISTS idx_claim_doc_evidence_claim ON claim_document_evidence (claim_id);
CREATE INDEX IF NOT EXISTS idx_approvals_org_approved_at ON approvals (org_id, approved_at);
CREATE INDEX IF NOT EXISTS idx_change_inbox_org_created ON change_inbox_items (org_id, created_at);

-- Enable and force Row-Level Security on all new tenant-scoped tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'documents',
    'document_processing_runs',
    'document_evidence',
    'claim_document_evidence'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_org_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (org_id = current_setting(''app.current_org_id'', true)::uuid) WITH CHECK (org_id = current_setting(''app.current_org_id'', true)::uuid)',
      tbl || '_org_isolation',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO briefready_app', tbl);
  END LOOP;
END $$;
