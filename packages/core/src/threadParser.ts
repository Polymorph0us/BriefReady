import { SpeakerRole } from '@briefready/contracts';

export interface ParsedThreadMessage {
  messageOrder: number;
  speakerName: string;
  speakerRole: SpeakerRole;
  inferredRole: SpeakerRole;
  sentAtRaw: string | null;
  content: string;
}

const TEAM_HINTS = /\b(me|myself|team|agency|developer|designer|pm|manager|we|studio|support)\b/i;
const CLIENT_HINTS = /\b(client|customer|founder|owner|buyer|stakeholder|bakery|clinic)\b/i;

function inferSpeakerRole(speakerName: string): SpeakerRole {
  if (CLIENT_HINTS.test(speakerName)) return 'client';
  if (TEAM_HINTS.test(speakerName)) return 'team';
  return 'unknown';
}

// Matches lines like: "[10:15 AM] Sarah (Client): We need Stripe" or "2026-12-10 - Me: Sounds good" or "Client: ..."
const LINE_SPEAKER_RE =
  /^(?:\[([^\]]+)\]\s*)?(?:(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?)\s*[-–]\s*)?([A-Za-z][A-Za-z0-9 ._()]{1,40}):\s+(.+)$/;

/**
 * Parses a pasted conversation thread into ordered message records.
 * Never confirms claims on its own; speaker roles remain editable by the user.
 */
export function parseConversationThread(rawThread: string): ParsedThreadMessage[] {
  const lines = rawThread.split(/\r?\n/);
  const messages: ParsedThreadMessage[] = [];
  let current: ParsedThreadMessage | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const match = LINE_SPEAKER_RE.exec(trimmed);
    if (match) {
      if (current) messages.push(current);
      const sentAtRaw = (match[1] || match[2] || '').trim() || null;
      const speakerName = match[3].trim();
      const content = match[4].trim();
      const inferredRole = inferSpeakerRole(speakerName);
      current = {
        messageOrder: messages.length + 1,
        speakerName,
        speakerRole: inferredRole,
        inferredRole,
        sentAtRaw,
        content,
      };
    } else if (current) {
      current.content = `${current.content}\n${trimmed}`;
    } else {
      current = {
        messageOrder: 1,
        speakerName: 'Unattributed',
        speakerRole: 'unknown',
        inferredRole: 'unknown',
        sentAtRaw: null,
        content: trimmed,
      };
    }
  }

  if (current) messages.push(current);
  return messages;
}
