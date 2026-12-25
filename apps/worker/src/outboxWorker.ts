import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import pino from 'pino';
import { DbClient, withOrgTx } from '../../api/src/db/client';
import { notifications, outboxEvents } from '../../api/src/db/schema';

const outboxLogger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: { paths: ['*.code', '*.token', '*.text', '*.rawText'], censor: '[REDACTED]' },
});

export interface OutboxDeliveryResult {
  delivered: boolean;
  error?: string;
}

export type EmailSenderFn = (event: {
  eventType: string;
  recipientEmail: string | null;
  summary: string;
  payload: Record<string, unknown>;
}) => Promise<OutboxDeliveryResult>;

const defaultEmailSender: EmailSenderFn = async (event) => {
  const providerUrl = process.env.EMAIL_PROVIDER_URL;
  if (!providerUrl) {
    // No external provider configured: record local notification without fabricating external delivery
    outboxLogger.info(
      { eventType: event.eventType, hasRecipient: Boolean(event.recipientEmail) },
      'EMAIL_PROVIDER_URL not configured; stored notification locally'
    );
    return { delivered: true };
  }

  const res = await fetch(providerUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.EMAIL_PROVIDER_API_KEY
        ? { Authorization: `Bearer ${process.env.EMAIL_PROVIDER_API_KEY}` }
        : {}),
    },
    body: JSON.stringify({
      to: event.recipientEmail,
      subject: `BriefReady: ${event.eventType}`,
      text: event.summary,
    }),
  });
  if (!res.ok) {
    return { delivered: false, error: `Email provider returned HTTP ${res.status}` };
  }
  return { delivered: true };
};

/**
 * Processes pending/retrying outbox events for an organisation with bounded retries and backoff (5.5).
 */
export async function processOutboxBatch(params: {
  db: DbClient;
  orgId: string;
  limit?: number;
  emailSender?: EmailSenderFn;
}): Promise<{ sent: number; retried: number; failed: number }> {
  const sender = params.emailSender ?? defaultEmailSender;
  const now = new Date();
  let sent = 0;
  let retried = 0;
  let failed = 0;

  const events = await withOrgTx(params.db, params.orgId, async (tx) => {
    return tx
      .select()
      .from(outboxEvents)
      .where(
        and(
          inArray(outboxEvents.status, ['PENDING', 'RETRYING']),
          lte(outboxEvents.nextAttemptAt, now)
        )
      )
      .orderBy(asc(outboxEvents.createdAt))
      .limit(params.limit ?? 20);
  });

  for (const ev of events) {
    const summary = `Event ${ev.eventType} recorded for project ${ev.projectId ?? 'n/a'}.`;
    const attemptNum = ev.attempts + 1;
    let delivery: OutboxDeliveryResult;
    try {
      delivery = await sender({
        eventType: ev.eventType,
        recipientEmail: ev.recipientEmail,
        summary,
        payload: (ev.payload as Record<string, unknown>) ?? {},
      });
    } catch (err) {
      delivery = {
        delivered: false,
        error: err instanceof Error ? err.message : 'Unknown email dispatch error',
      };
    }

    await withOrgTx(params.db, params.orgId, async (tx) => {
      if (delivery.delivered) {
        await tx
          .update(outboxEvents)
          .set({
            status: 'SENT',
            attempts: attemptNum,
            lastError: null,
            sentAt: new Date(),
          })
          .where(eq(outboxEvents.id, ev.id));

        await tx.insert(notifications).values({
          orgId: params.orgId,
          outboxEventId: ev.id,
          eventType: ev.eventType,
          recipientEmail: ev.recipientEmail,
          summary,
          status: process.env.EMAIL_PROVIDER_URL ? 'SENT' : 'LOGGED_LOCAL',
        });
        sent += 1;
      } else {
        const exhausted = attemptNum >= ev.maxAttempts;
        const backoffMs = Math.min(60_000, 1000 * 2 ** attemptNum);
        await tx
          .update(outboxEvents)
          .set({
            status: exhausted ? 'FAILED' : 'RETRYING',
            attempts: attemptNum,
            lastError: (delivery.error ?? 'Delivery failed').slice(0, 500),
            nextAttemptAt: new Date(Date.now() + backoffMs),
          })
          .where(eq(outboxEvents.id, ev.id));

        if (exhausted) failed += 1;
        else retried += 1;
      }
    });
  }

  return { sent, retried, failed };
}
