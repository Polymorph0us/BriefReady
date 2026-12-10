import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema, VagueTermFilterSchema } from '@/lib/brief/schema';
import { extractWithLLM } from '@/lib/brief/llmExtractor';
import { mergeAndVerifyBrief } from '@/lib/brief/mergeAndVerify';

const MAX_BODY_BYTES = 32_768;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const ipBuckets = new Map<string, number[]>();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function isRateLimited(ip: string, now = Date.now()): boolean {
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  if (ipBuckets.size > 100) {
    for (const [key, entries] of ipBuckets.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) ipBuckets.delete(key);
      else ipBuckets.set(key, fresh);
    }
  }
  const timestamps = (ipBuckets.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipBuckets.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  ipBuckets.set(ip, timestamps);
  return false;
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Too many requests. Please wait a minute before analyzing again.' },
      { status: 429, headers: { 'Retry-After': '60' } }
    );
  }

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: 'Request payload too large (max 32 KB).' },
        { status: 413 }
      );
    }
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: 'Unable to parse request body as JSON.' },
      { status: 400 }
    );
  }

  const parsed = AnalyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Invalid request payload.',
      },
      { status: 400 }
    );
  }

  try {
    const { rawText, templateHint, vagueTermFilter } = parsed.data;
    const parsedHintFilter = VagueTermFilterSchema.safeParse(templateHint);
    const effectiveVagueTermFilter = vagueTermFilter ?? (parsedHintFilter.success ? parsedHintFilter.data : 'auto');
    const llmResult = await extractWithLLM(rawText, effectiveVagueTermFilter);
    const warnings = llmResult.warning ? [llmResult.warning] : [];

    const brief = mergeAndVerifyBrief({
      rawText,
      templateHint,
      vagueTermFilter: effectiveVagueTermFilter,
      llmExtraction: llmResult.extraction,
      warnings,
    });

    return NextResponse.json(brief, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Internal server error while analyzing brief.' },
      { status: 500 }
    );
  }
}
