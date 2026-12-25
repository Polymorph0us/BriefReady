import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const organisations = pgTable('organisations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const memberships = pgTable(
  'memberships',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // owner | admin | member | viewer
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] })]
);

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  csrfToken: text('csrf_token').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  templateHint: text('template_hint').notNull().default('auto'),
  playbookVersionId: uuid('playbook_version_id'),
  version: integer('version').notNull().default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  retentionExpiresAt: timestamp('retention_expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const catalogues = pgTable('catalogues', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const catalogueVersions = pgTable('catalogue_versions', {
  id: text('id').primaryKey(),
  catalogueId: text('catalogue_id')
    .notNull()
    .references(() => catalogues.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const slots = pgTable('slots', {
  id: text('id').primaryKey(),
  catalogueVersionId: text('catalogue_version_id')
    .notNull()
    .references(() => catalogueVersions.id, { onDelete: 'cascade' }),
  ruleId: text('rule_id').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  singleValued: boolean('single_valued').notNull().default(false),
  required: boolean('required').notNull().default(false),
  question: text('question').notNull(),
});

export const sources = pgTable('sources', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  provenance: text('provenance').notNull(), // request | client_reply | user_note
  text: text('text').notNull(),
  author: text('author'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const segments = pgTable('segments', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  startOffset: integer('start_offset').notNull(),
  endOffset: integer('end_offset').notNull(),
  text: text('text').notNull(),
});

export const analysisRuns = pgTable('analysis_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  catalogueVersionId: text('catalogue_version_id')
    .notNull()
    .references(() => catalogueVersions.id),
  mode: text('mode').notNull(), // hybrid | local
  provider: text('provider'),
  model: text('model'),
  promptVersion: text('prompt_version').notNull(),
  outputSchemaVersion: text('output_schema_version').notNull().default('p3-schema-v1'),
  rulesVersion: text('rules_version').notNull(),
  tokensUsed: integer('tokens_used').notNull().default(0),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const claims = pgTable('claims', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  runId: uuid('run_id').references(() => analysisRuns.id, { onDelete: 'set null' }),
  slotId: text('slot_id').notNull(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  state: text('state').notNull(),
  provenance: text('provenance').notNull(),
  verificationResult: jsonb('verification_result'),
  userDecision: jsonb('user_decision'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const evidence = pgTable('evidence', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  claimId: uuid('claim_id')
    .notNull()
    .references(() => claims.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  quote: text('quote').notNull(),
  quoteStart: integer('quote_start').notNull(),
  quoteEnd: integer('quote_end').notNull(),
});

export const relationsTable = pgTable('relations', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // supersedes | contradicts | answers
  fromClaimId: uuid('from_claim_id')
    .notNull()
    .references(() => claims.id, { onDelete: 'cascade' }),
  toClaimId: uuid('to_claim_id')
    .notNull()
    .references(() => claims.id, { onDelete: 'cascade' }),
});

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    statusCode: integer('status_code').notNull(),
    responseBody: jsonb('response_body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.key, t.method, t.path] })]
);

export const analysisJobs = pgTable('analysis_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  pipelineVersion: text('pipeline_version').notNull(),
  jobType: text('job_type').notNull().default('analyze_source'),
  state: text('state').notNull().default('QUEUED'),
  currentStage: text('current_stage'),
  attempt: integer('attempt').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(3),
  idempotencyKey: text('idempotency_key').notNull(),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  runId: uuid('run_id').references(() => analysisRuns.id, { onDelete: 'set null' }),
  pgbossJobId: text('pgboss_job_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const playbooks = pgTable('playbooks', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const playbookVersions = pgTable('playbook_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  playbookId: uuid('playbook_id')
    .notNull()
    .references(() => playbooks.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  rules: jsonb('rules').notNull().default([]),
  publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
});

export const threadMessages = pgTable('thread_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  messageOrder: integer('message_order').notNull(),
  speakerName: text('speaker_name').notNull(),
  speakerRole: text('speaker_role').notNull(),
  inferredRole: text('inferred_role').notNull(),
  sentAtRaw: text('sent_at_raw'),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const conflicts = pgTable('conflicts', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  slotId: text('slot_id').notNull(),
  comparisonType: text('comparison_type').notNull(),
  status: text('status').notNull().default('OPEN'),
  reason: text('reason').notNull(),
  claimAId: uuid('claim_a_id').references(() => claims.id, { onDelete: 'set null' }),
  claimBId: uuid('claim_b_id').references(() => claims.id, { onDelete: 'set null' }),
  evidenceAQuote: text('evidence_a_quote'),
  evidenceBQuote: text('evidence_b_quote'),
  resolutionNote: text('resolution_note'),
  resolvedBy: text('resolved_by'),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const projectQuestions = pgTable('project_questions', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  questionText: text('question_text').notNull(),
  questionType: text('question_type').notNull(),
  priority: text('priority').notNull(),
  blockingImpact: integer('blocking_impact').notNull(),
  suggestedOptions: jsonb('suggested_options').notNull().default([]),
  requiredClarification: text('required_clarification').notNull(),
  status: text('status').notNull().default('OPEN'),
  orderingReason: text('ordering_reason').notNull(),
  rankOrder: integer('rank_order').notNull().default(0),
  relatedClaimIds: jsonb('related_claim_ids').notNull().default([]),
  relatedConflictIds: jsonb('related_conflict_ids').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const questionAnswers = pgTable('question_answers', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  questionId: uuid('question_id')
    .notNull()
    .references(() => projectQuestions.id, { onDelete: 'cascade' }),
  selectedOptionId: text('selected_option_id'),
  answerText: text('answer_text').notNull(),
  provenance: text('provenance').notNull(),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const replyProposals = pgTable('reply_proposals', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  replySourceId: uuid('reply_source_id')
    .notNull()
    .references(() => sources.id, { onDelete: 'cascade' }),
  questionId: uuid('question_id').references(() => projectQuestions.id, { onDelete: 'set null' }),
  targetClaimId: uuid('target_claim_id').references(() => claims.id, { onDelete: 'set null' }),
  slotId: text('slot_id').notNull(),
  previousValue: text('previous_value'),
  proposedValue: text('proposed_value').notNull(),
  changeType: text('change_type').notNull(),
  supportingQuote: text('supporting_quote').notNull(),
  quoteStart: integer('quote_start'),
  quoteEnd: integer('quote_end'),
  explanation: text('explanation').notNull(),
  validationResult: jsonb('validation_result').notNull().default({ supported: true, reasons: [] }),
  status: text('status').notNull().default('PENDING_REVIEW'),
  decidedBy: text('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const correctionCaptures = pgTable('correction_captures', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  originalProposal: text('original_proposal').notNull(),
  userCorrection: text('user_correction').notNull(),
  anonymizedContext: text('anonymized_context').notNull(),
  consentGiven: boolean('consent_given').notNull().default(false),
  reviewStatus: text('review_status').notNull().default('PENDING_REVIEW'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Phase 5 Tables ---

export const retentionPolicies = pgTable('retention_policies', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectRetentionDays: integer('project_retention_days').notNull().default(30),
  backupExpiryDays: integer('backup_expiry_days').notNull().default(90),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const baselines = pgTable('baselines', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const baselineVersions = pgTable('baseline_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  baselineId: uuid('baseline_id')
    .notNull()
    .references(() => baselines.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  parentVersionId: uuid('parent_version_id'),
  canonicalHash: text('canonical_hash').notNull(),
  claimsSnapshot: jsonb('claims_snapshot').notNull(),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const claimComments = pgTable('claim_comments', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  claimId: uuid('claim_id')
    .notNull()
    .references(() => claims.id, { onDelete: 'cascade' }),
  baselineVersionId: uuid('baseline_version_id'),
  authorEmail: text('author_email').notNull(),
  authorRole: text('author_role').notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const shareLinks = pgTable('share_links', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  baselineVersionId: uuid('baseline_version_id')
    .notNull()
    .references(() => baselineVersions.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  clientEmail: text('client_email'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const verificationCodes = pgTable('verification_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  shareLinkId: uuid('share_link_id')
    .notNull()
    .references(() => shareLinks.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const outboxEvents = pgTable('outbox_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id'),
  eventType: text('event_type').notNull(),
  recipientEmail: text('recipient_email'),
  payload: jsonb('payload').notNull().default({}),
  idempotencyKey: text('idempotency_key').notNull(),
  status: text('status').notNull().default('PENDING'),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(3),
  lastError: text('last_error'),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  outboxEventId: uuid('outbox_event_id'),
  eventType: text('event_type').notNull(),
  recipientEmail: text('recipient_email'),
  summary: text('summary').notNull(),
  status: text('status').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const clientPortalSubmissions = pgTable('client_portal_submissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  shareLinkId: uuid('share_link_id')
    .notNull()
    .references(() => shareLinks.id, { onDelete: 'cascade' }),
  questionId: uuid('question_id')
    .notNull()
    .references(() => projectQuestions.id, { onDelete: 'cascade' }),
  choice: text('choice').notNull(),
  answerText: text('answer_text'),
  context: text('context'),
  reviewStatus: text('review_status').notNull().default('PENDING_REVIEW'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const approvals = pgTable('approvals', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id),
  projectId: uuid('project_id'),
  baselineVersionId: uuid('baseline_version_id'),
  versionHash: text('version_hash').notNull(),
  approverEmail: text('approver_email').notNull(),
  approverName: text('approver_name').notNull(),
  verificationCodeId: uuid('verification_code_id'),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditChain = pgTable('audit_chain', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id),
  projectId: uuid('project_id'),
  seq: integer('seq').notNull(),
  action: text('action').notNull(),
  actor: text('actor').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  metadata: jsonb('metadata').notNull().default({}),
  prevHash: text('prev_hash').notNull(),
  entryHash: text('entry_hash').notNull(),
  createdAt: text('created_at').notNull(),
});

export const changeInboxItems = pgTable('change_inbox_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  baselineVersionId: uuid('baseline_version_id'),
  requestText: text('request_text').notNull(),
  submittedBy: text('submitted_by'),
  suggestedClassification: text('suggested_classification').notNull(),
  finalClassification: text('final_classification'),
  explanation: text('explanation').notNull(),
  evidenceClaimIds: jsonb('evidence_claim_ids').notNull().default([]),
  evidenceQuotes: jsonb('evidence_quotes').notNull().default([]),
  abstained: boolean('abstained').notNull().default(false),
  reviewStatus: text('review_status').notNull().default('PENDING_REVIEW'),
  reviewedBy: text('reviewed_by'),
  reviewNote: text('review_note'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const changeRequests = pgTable('change_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  inboxItemId: uuid('inbox_item_id')
    .notNull()
    .references(() => changeInboxItems.id, { onDelete: 'cascade' }),
  classification: text('classification').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  status: text('status').notNull().default('OPEN'),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// ── Phase 6: Extended Intake and Insights ────────────────────────────────────
export const documents = pgTable('documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  originalFilename: text('original_filename').notNull(),
  fileType: text('file_type').notNull(), // pdf | docx
  fileSizeBytes: integer('file_size_bytes').notNull(),
  mimeType: text('mime_type').notNull(),
  sha256Hash: text('sha256_hash').notNull(),
  storageKey: text('storage_key').notNull().unique(),
  status: text('status').notNull().default('UPLOADED'),
  parserVersion: text('parser_version').notNull().default('p6-parser-v1'),
  pageCount: integer('page_count'),
  paragraphCount: integer('paragraph_count'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  metadata: jsonb('metadata').notNull().default({}),
  version: integer('version').notNull().default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const documentProcessingRuns = pgTable('document_processing_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  parserVersion: text('parser_version').notNull(),
  status: text('status').notNull(),
  pageCount: integer('page_count'),
  paragraphCount: integer('paragraph_count'),
  evidenceCount: integer('evidence_count').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const documentEvidence = pgTable('document_evidence', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id')
    .notNull()
    .references(() => organisations.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  documentId: uuid('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  documentVersion: integer('document_version').notNull().default(1),
  sourceFileHash: text('source_file_hash').notNull(),
  fileType: text('file_type').notNull(),
  pageNumber: integer('page_number'),
  pageIndex: integer('page_index'),
  paragraphId: text('paragraph_id'),
  headingPath: text('heading_path'),
  sectionType: text('section_type').notNull(),
  charStart: integer('char_start'),
  charEnd: integer('char_end'),
  excerpt: text('excerpt').notNull(),
  extractionMethod: text('extraction_method').notNull(),
  parserVersion: text('parser_version').notNull(),
  confidence: doublePrecision('confidence').notNull().default(1.0),
  reviewStatus: text('review_status').notNull().default('UNREVIEWED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const claimDocumentEvidence = pgTable(
  'claim_document_evidence',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organisations.id, { onDelete: 'cascade' }),
    claimId: uuid('claim_id')
      .notNull()
      .references(() => claims.id, { onDelete: 'cascade' }),
    documentEvidenceId: uuid('document_evidence_id')
      .notNull()
      .references(() => documentEvidence.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.claimId, t.documentEvidenceId] })]
);
