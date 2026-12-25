export interface RedactionEntry {
  kind: 'email' | 'phone' | 'secret';
  placeholder: string;
  originalStart: number;
  originalEnd: number;
  redactedStart: number;
  redactedEnd: number;
}

export interface RedactionResult {
  redactedText: string;
  entries: RedactionEntry[];
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const SECRET_RE = /\b(?:sk|pk|gsk|ghp)_[A-Za-z0-9_-]{12,}\b/g;
const PHONE_RE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

/**
 * Masks sensitive contact details & secrets before external AI calls while
 * preserving exact offset mappings back to the original source text.
 */
export function redactSensitiveText(originalText: string): RedactionResult {
  const matches: Array<{ start: number; end: number; kind: RedactionEntry['kind'] }> = [];

  const collect = (re: RegExp, kind: RedactionEntry['kind']) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(originalText)) !== null) {
      matches.push({ start: m.index, end: m.index + m[0].length, kind });
    }
  };

  collect(EMAIL_RE, 'email');
  collect(SECRET_RE, 'secret');
  collect(PHONE_RE, 'phone');

  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  // Deduplicate overlapping matches
  const nonOverlapping: typeof matches = [];
  for (const m of matches) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (!prev || m.start >= prev.end) {
      nonOverlapping.push(m);
    }
  }

  let redactedText = '';
  let origCursor = 0;
  const counts: Record<RedactionEntry['kind'], number> = { email: 0, phone: 0, secret: 0 };
  const entries: RedactionEntry[] = [];

  for (const m of nonOverlapping) {
    redactedText += originalText.slice(origCursor, m.start);
    counts[m.kind] += 1;
    const tag = `[REDACTED_${m.kind.toUpperCase()}_${counts[m.kind]}]`;
    const redactedStart = redactedText.length;
    redactedText += tag;
    const redactedEnd = redactedText.length;

    entries.push({
      kind: m.kind,
      placeholder: tag,
      originalStart: m.start,
      originalEnd: m.end,
      redactedStart,
      redactedEnd,
    });
    origCursor = m.end;
  }

  redactedText += originalText.slice(origCursor);
  return { redactedText, entries };
}

/** Maps a character offset in `redactedText` back to the exact offset in `originalText`. */
export function mapRedactedOffsetToOriginal(
  redactedOffset: number,
  entries: RedactionEntry[]
): number {
  let delta = 0;
  for (const entry of entries) {
    if (redactedOffset < entry.redactedStart) {
      break;
    }
    if (redactedOffset <= entry.redactedEnd) {
      return entry.originalStart;
    }
    delta += (entry.originalEnd - entry.originalStart) - (entry.redactedEnd - entry.redactedStart);
  }
  return Math.max(0, redactedOffset + delta);
}

/** Maps a span `[redactedStart, redactedEnd]` in `redactedText` back to `originalText`. */
export function mapRedactedSpanToOriginal(
  redactedStart: number,
  redactedEnd: number,
  entries: RedactionEntry[]
): { start: number; end: number } {
  return {
    start: mapRedactedOffsetToOriginal(redactedStart, entries),
    end: mapRedactedOffsetToOriginal(redactedEnd, entries),
  };
}
