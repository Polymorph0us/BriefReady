import { NextResponse } from 'next/server';
import {
  AnalyzeRequestSchema,
  MAX_RAW_TEXT_CHARS,
  VagueTermFilterSchema,
} from '@briefready/contracts';
import { extractWithLLM } from '@briefready/core';
import { mergeAndVerifyBrief } from '@briefready/core';
import {
  checkRateLimit,
  consumeDailyTokenBudget,
  estimateRequestTokens,
} from '@briefready/core';

// UTF-8 max for 10,000 chars (up to 4 bytes/char) + JSON wrapper fields
const MAX_BODY_BYTES = MAX_RAW_TEXT_CHARS * 4 + 2_048;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { limited } = await checkRateLimit(ip);
  if (limited) {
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
        { error: `Request payload too large (max ${MAX_RAW_TEXT_CHARS.toLocaleString()} characters).` },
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
    const effectiveVagueTermFilter =
      vagueTermFilter ?? (parsedHintFilter.success ? parsedHintFilter.data : 'auto');

    const budget = await consumeDailyTokenBudget(estimateRequestTokens(rawText));
    const llmResult = budget.allowed
      ? await extractWithLLM(rawText, effectiveVagueTermFilter)
      : {
          extraction: null,
          warning: 'Daily LLM token budget reached; analyzed in local rule engine mode.',
        };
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
