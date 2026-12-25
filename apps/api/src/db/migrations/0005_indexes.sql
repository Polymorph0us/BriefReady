-- 4.13 Evidence-based composite indexes for frequent Phase 4 workspace queries
CREATE INDEX IF NOT EXISTS idx_claims_project_state ON claims (project_id, state);
CREATE INDEX IF NOT EXISTS idx_claims_project_slot ON claims (project_id, slot_id);
CREATE INDEX IF NOT EXISTS idx_proposals_project_status ON reply_proposals (project_id, status);
CREATE INDEX IF NOT EXISTS idx_questions_project_rank ON project_questions (project_id, rank_order);
CREATE INDEX IF NOT EXISTS idx_thread_messages_project_order ON thread_messages (project_id, message_order);
