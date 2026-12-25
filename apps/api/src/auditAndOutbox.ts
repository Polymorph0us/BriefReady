import { desc, eq, sql } from 'drizzle-orm';
import { AUDIT_GENESIS_HASH, computeAuditEntryHash } from '@briefready/core';
import { DbClient } from './db/client';
import { auditChain, outboxEvents } from './db/schema';

/**
 * Appends an entry to the per-organisation hash-linked audit chain (5.8).
 * Uses a transaction-scoped advisory lock so concurrent writes remain strictly ordered.
 */
export async function appendAuditEntry(
  tx: DbClient,
  params: {
    orgId: string;
    projectId?: string | null;
    action: string;
    actor: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${params.orgId}))`);

  const prevRows = await tx
    .select({ seq: auditChain.seq, entryHash: auditChain.entryHash })
    .from(auditChain)
    .where(eq(auditChain.orgId, params.orgId))
    .orderBy(desc(auditChain.seq))
    .limit(1);

  const prev = prevRows[0];
  const seq = (prev?.seq ?? 0) + 1;
  const prevHash = prev?.entryHash ?? AUDIT_GENESIS_HASH;
  const createdAt = new Date().toISOString();
  const metadata = params.metadata ?? {};

  const entryHash = computeAuditEntryHash({
    orgId: params.orgId,
    projectId: params.projectId ?? null,
    seq,
    action: params.action,
    actor: params.actor,
    entityType: params.entityType,
    entityId: params.entityId ?? null,
    metadata,
    prevHash,
    createdAt,
  });

  const [inserted] = await tx
    .insert(auditChain)
    .values({
      orgId: params.orgId,
      projectId: params.projectId ?? null,
      seq,
      action: params.action,
      actor: params.actor,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      metadata,
      prevHash,
      entryHash,
      createdAt,
    })
    .returning();

  return inserted;
}

/**
 * Inserts a transactional outbox event inside the caller's DB transaction (5.5).
 * Idempotency key prevents duplicate events on retries.
 */
export async function enqueueOutboxEvent(
  tx: DbClient,
  params: {
    orgId: string;
    projectId?: string | null;
    eventType: string;
    recipientEmail?: string | null;
    payload?: Record<string, unknown>;
    idempotencyKey: string;
  }
) {
  const [inserted] = await tx
    .insert(outboxEvents)
    .values({
      orgId: params.orgId,
      projectId: params.projectId ?? null,
      eventType: params.eventType,
      recipientEmail: params.recipientEmail ?? null,
      payload: params.payload ?? {},
      idempotencyKey: params.idempotencyKey,
      status: 'PENDING',
    })
    .onConflictDoNothing()
    .returning();

  return inserted ?? null;
}
