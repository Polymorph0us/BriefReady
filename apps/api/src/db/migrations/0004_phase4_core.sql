-- Phase 4 Core Product tables (strictly additive)

-- 4.8 Team Playbooks (immutable published versions)
CREATE TABLE IF NOT EXISTS playbooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS playbook_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  playbook_id UUID NOT NULL REFERENCES playbooks(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (playbook_id, version)
);

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS playbook_version_id UUID REFERENCES playbook_versions(id) ON DELETE SET NULL;

ALTER TABLE claims
  ADD COLUMN IF NOT EXISTS verification_result JSONB,
  ADD COLUMN IF NOT EXISTS user_decision JSONB,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_state_check;
ALTER TABLE claims ADD CONSTRAINT claims_state_check
  CHECK (state IN ('Confirmed', 'Proposed', 'Unclear', 'Unresolved', 'Conflicting', 'Excluded', 'Missing', 'Rejected'));

-- 4.1 Thread Messages
CREATE TABLE IF NOT EXISTS thread_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  message_order INTEGER NOT NULL,
  speaker_name TEXT NOT NULL,
  speaker_role TEXT NOT NULL CHECK (speaker_role IN ('client', 'team', 'unknown')),
  inferred_role TEXT NOT NULL CHECK (inferred_role IN ('client', 'team', 'unknown')),
  sent_at_raw TEXT,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.2 Conflicts
CREATE TABLE IF NOT EXISTS conflicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL,
  comparison_type TEXT NOT NULL CHECK (comparison_type IN ('typed', 'semantic')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED', 'NEEDS_CLARIFICATION')),
  reason TEXT NOT NULL,
  claim_a_id UUID REFERENCES claims(id) ON DELETE SET NULL,
  claim_b_id UUID REFERENCES claims(id) ON DELETE SET NULL,
  evidence_a_quote TEXT,
  evidence_b_quote TEXT,
  resolution_note TEXT,
  resolved_by TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.4 Questions & Answers
CREATE TABLE IF NOT EXISTS project_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_type TEXT NOT NULL CHECK (question_type IN ('missing_info', 'conflict', 'ambiguous_term', 'unclear_requirement', 'acceptance_criteria')),
  priority TEXT NOT NULL CHECK (priority IN ('high', 'medium', 'low')),
  blocking_impact INTEGER NOT NULL CHECK (blocking_impact >= 1 AND blocking_impact <= 10),
  suggested_options JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_clarification TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SENT', 'ANSWERED', 'DISMISSED')),
  ordering_reason TEXT NOT NULL,
  rank_order INTEGER NOT NULL DEFAULT 0,
  related_claim_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  related_conflict_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS question_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES project_questions(id) ON DELETE CASCADE,
  selected_option_id TEXT,
  answer_text TEXT NOT NULL,
  provenance TEXT NOT NULL CHECK (provenance IN ('request', 'client_reply', 'user_note')),
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.6 Reply Change Proposals
CREATE TABLE IF NOT EXISTS reply_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reply_source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  question_id UUID REFERENCES project_questions(id) ON DELETE SET NULL,
  target_claim_id UUID REFERENCES claims(id) ON DELETE SET NULL,
  slot_id TEXT NOT NULL,
  previous_value TEXT,
  proposed_value TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK (change_type IN ('confirm', 'clarify', 'modify', 'exclude', 'add')),
  supporting_quote TEXT NOT NULL,
  quote_start INTEGER,
  quote_end INTEGER,
  explanation TEXT NOT NULL,
  validation_result JSONB NOT NULL DEFAULT '{"supported":true,"reasons":[]}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'NEEDS_CLARIFICATION')),
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4.14 Correction Capture
CREATE TABLE IF NOT EXISTS correction_captures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  original_proposal TEXT NOT NULL,
  user_correction TEXT NOT NULL,
  anonymized_context TEXT NOT NULL,
  consent_given BOOLEAN NOT NULL DEFAULT false,
  review_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (review_status IN ('PENDING_REVIEW', 'APPROVED_FOR_DEV', 'REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Row-Level Security for all Phase 4 tenant-scoped tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'playbooks',
    'playbook_versions',
    'thread_messages',
    'conflicts',
    'project_questions',
    'question_answers',
    'reply_proposals',
    'correction_captures'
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
