-- Phase 5: Collaboration, Baselines, Share Links, Outbox, Approvals, Audit Chain, Change Inbox

-- 5.1 Soft deletion & retention support on projects
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS retention_expires_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS retention_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_retention_days INTEGER NOT NULL DEFAULT 30 CHECK (project_retention_days >= 1),
  backup_expiry_days INTEGER NOT NULL DEFAULT 90 CHECK (backup_expiry_days >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id)
);

-- 5.2 Baselines & Immutable Versions
CREATE TABLE IF NOT EXISTS baselines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS baseline_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  baseline_id UUID NOT NULL REFERENCES baselines(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  parent_version_id UUID REFERENCES baseline_versions(id),
  canonical_hash TEXT NOT NULL CHECK (length(canonical_hash) = 64),
  claims_snapshot JSONB NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (baseline_id, version_number)
);

-- Enforce immutability of baseline_versions at database level
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable; updates and deletes are prohibited.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS baseline_versions_immutable ON baseline_versions;
CREATE TRIGGER baseline_versions_immutable
  BEFORE UPDATE OR DELETE ON baseline_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

-- 5.3 Claim-level Comments
CREATE TABLE IF NOT EXISTS claim_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  claim_id UUID NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  baseline_version_id UUID REFERENCES baseline_versions(id) ON DELETE SET NULL,
  author_email TEXT NOT NULL,
  author_role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5.4 Secure Share Links (hashed tokens only) & Verification Codes (hashed codes only)
CREATE TABLE IF NOT EXISTS share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  baseline_version_id UUID NOT NULL REFERENCES baseline_versions(id) ON DELETE RESTRICT,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  client_email TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS verification_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  share_link_id UUID NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64),
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5.5 Transactional Outbox & Notifications
CREATE TABLE IF NOT EXISTS outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  recipient_email TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'RETRYING', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  outbox_event_id UUID REFERENCES outbox_events(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  recipient_email TEXT,
  summary TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5.6 Client Portal Submissions
CREATE TABLE IF NOT EXISTS client_portal_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  share_link_id UUID NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES project_questions(id) ON DELETE CASCADE,
  choice TEXT NOT NULL CHECK (choice IN ('specific', 'not_sure', 'you_decide')),
  answer_text TEXT,
  context TEXT,
  review_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (review_status IN ('PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'NEEDS_CLARIFICATION')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (share_link_id, question_id)
);

-- 5.7 Version-Bound Approvals (preserved on project deletion via ON DELETE SET NULL)
CREATE TABLE IF NOT EXISTS approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  baseline_version_id UUID REFERENCES baseline_versions(id) ON DELETE SET NULL,
  version_hash TEXT NOT NULL CHECK (length(version_hash) = 64),
  approver_email TEXT NOT NULL,
  approver_name TEXT NOT NULL,
  verification_code_id UUID REFERENCES verification_codes(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (baseline_version_id, version_hash, approver_email)
);

-- 5.8 Append-Only Hash-Linked Audit Chain
CREATE TABLE IF NOT EXISTS audit_chain (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  project_id UUID,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL CHECK (length(prev_hash) = 64),
  entry_hash TEXT NOT NULL CHECK (length(entry_hash) = 64),
  created_at TEXT NOT NULL,
  UNIQUE (org_id, seq)
);

DROP TRIGGER IF EXISTS audit_chain_immutable ON audit_chain;
CREATE TRIGGER audit_chain_immutable
  BEFORE UPDATE OR DELETE ON audit_chain
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

-- 5.9 Change Inbox & Formal Change Requests
CREATE TABLE IF NOT EXISTS change_inbox_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  baseline_version_id UUID REFERENCES baseline_versions(id) ON DELETE SET NULL,
  request_text TEXT NOT NULL,
  submitted_by TEXT,
  suggested_classification TEXT NOT NULL CHECK (suggested_classification IN ('IN_SCOPE', 'SCOPE_CHANGE', 'NEW_REQUEST', 'UNCLEAR')),
  final_classification TEXT CHECK (final_classification IN ('IN_SCOPE', 'SCOPE_CHANGE', 'NEW_REQUEST', 'UNCLEAR')),
  explanation TEXT NOT NULL,
  evidence_claim_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_quotes JSONB NOT NULL DEFAULT '[]'::jsonb,
  abstained BOOLEAN NOT NULL DEFAULT false,
  review_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (review_status IN ('PENDING_REVIEW', 'ACCEPTED', 'REJECTED')),
  reviewed_by TEXT,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  inbox_item_id UUID NOT NULL REFERENCES change_inbox_items(id) ON DELETE CASCADE,
  classification TEXT NOT NULL CHECK (classification IN ('SCOPE_CHANGE', 'NEW_REQUEST')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'APPROVED', 'REJECTED')),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable FORCE ROW LEVEL SECURITY on all Phase 5 tenant-scoped tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'retention_policies',
    'baselines',
    'baseline_versions',
    'claim_comments',
    'share_links',
    'verification_codes',
    'outbox_events',
    'notifications',
    'client_portal_submissions',
    'approvals',
    'audit_chain',
    'change_inbox_items',
    'change_requests'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_org_isolation ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_org_isolation ON %I USING (org_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid) WITH CHECK (org_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid)',
      tbl, tbl
    );
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'briefready_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO briefready_app;
  END IF;
END
$$;
