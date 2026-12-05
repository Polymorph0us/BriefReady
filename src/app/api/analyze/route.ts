import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema } from '@/lib/brief/schema';
import { extractWithLLM } from '@/lib/brief/llmExtractor';
import { mergeAndVerifyBrief } from '@/lib/brief/mergeAndVerify';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = AnalyzeRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid request payload.',
        },
        { status: 400 }
      );
    }

    const { rawText, templateHint } = parsed.data;
    const llmResult = await extractWithLLM(rawText);
    const warnings = llmResult.warning ? [llmResult.warning] : [];

    const brief = mergeAndVerifyBrief({
      rawText,
      templateHint,
      llmExtraction: llmResult.extraction,
      warnings,
    });

    return NextResponse.json(brief, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Unable to parse request body as JSON.' },
      { status: 400 }
    );
  }
}
