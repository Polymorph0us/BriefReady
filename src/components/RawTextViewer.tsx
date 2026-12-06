'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Edit3, RefreshCw, X } from 'lucide-react';
import { RequirementItem } from '@/lib/brief/schema';
import { useBriefStore } from '@/store/useBriefStore';

interface SpanSegment {
  text: string;
  item?: RequirementItem;
}

function buildTextSegments(
  rawText: string,
  items: RequirementItem[],
  activeHighlightId: string | null
): SpanSegment[] {
  const withOffsets = items
    .filter(
      (i) =>
        (i.status === 'confirmed' || i.status === 'unclear') &&
        typeof i.quoteStart === 'number' &&
        typeof i.quoteEnd === 'number' &&
        i.quoteEnd > i.quoteStart &&
        i.quoteEnd <= rawText.length
    )
    .sort((a, b) => {
      // If one is actively selected, prioritize it when resolving overlaps
      if (a.id === activeHighlightId) return -1;
      if (b.id === activeHighlightId) return 1;
      return (a.quoteStart ?? 0) - (b.quoteStart ?? 0);
    });

  // Select non-overlapping spans
  const chosen: RequirementItem[] = [];
  for (const candidate of withOffsets) {
    const start = candidate.quoteStart!;
    const end = candidate.quoteEnd!;
    const overlaps = chosen.some((c) => !(end <= c.quoteStart! || start >= c.quoteEnd!));
    if (!overlaps) {
      chosen.push(candidate);
    }
  }
  chosen.sort((a, b) => a.quoteStart! - b.quoteStart!);

  const segments: SpanSegment[] = [];
  let cursor = 0;

  for (const item of chosen) {
    const start = item.quoteStart!;
    const end = item.quoteEnd!;
    if (start > cursor) {
      segments.push({ text: rawText.slice(cursor, start) });
    }
    segments.push({ text: rawText.slice(start, end), item });
    cursor = end;
  }

  if (cursor < rawText.length) {
    segments.push({ text: rawText.slice(cursor) });
  }

  return segments;
}

export function RawTextViewer() {
  const {
    currentBrief,
    activeHighlightId,
    setActiveHighlightId,
    analyzeRawText,
    isAnalyzing,
    theme,
  } = useBriefStore();

  const [isEditingRaw, setIsEditingRaw] = useState(false);
  const [draftText, setDraftText] = useState(currentBrief?.rawText ?? '');
  const markRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (activeHighlightId && markRefs.current[activeHighlightId]) {
      markRefs.current[activeHighlightId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeHighlightId]);

  const segments = useMemo(() => {
    if (!currentBrief) return [];
    return buildTextSegments(currentBrief.rawText, currentBrief.items, activeHighlightId);
  }, [currentBrief, activeHighlightId]);

  if (!currentBrief) return null;

  const isDark = theme === 'dark';

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border ${
        isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
      }`}
    >
      <div
        className={`flex items-center justify-between border-b px-4 py-3 ${
          isDark ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Original Client Request
          </h2>
          <p className="text-[11px] text-slate-400">
            Click highlighted text to inspect the linked brief item
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setDraftText(currentBrief.rawText);
            setIsEditingRaw((v) => !v);
          }}
          className={`no-print inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            isDark
              ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          {isEditingRaw ? (
            <>
              <X className="h-3.5 w-3.5" />
              Cancel
            </>
          ) : (
            <>
              <Edit3 className="h-3.5 w-3.5" />
              Edit &amp; Re-analyze
            </>
          )}
        </button>
      </div>

      <div className="flex-1 p-4">
        {isEditingRaw ? (
          <div className="space-y-3">
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={10}
              className={`w-full rounded-xl border p-3 text-sm leading-relaxed outline-none focus:ring-2 ${
                isDark
                  ? 'border-slate-700 bg-slate-950 text-slate-100 focus:border-emerald-500 focus:ring-emerald-500/20'
                  : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
              }`}
            />
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] ${
                  draftText.trim().length > 10000
                    ? 'font-semibold text-rose-500'
                    : 'text-slate-400'
                }`}
              >
                {draftText.length.toLocaleString()} / 10,000 characters
              </span>
              <button
                type="button"
                disabled={
                  isAnalyzing ||
                  draftText.trim().length < 10 ||
                  draftText.trim().length > 10000
                }
                onClick={async () => {
                  await analyzeRawText(draftText);
                  setIsEditingRaw(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#147D5C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                Re-analyze Brief
              </button>
            </div>
          </div>
        ) : (
          <div
            className={`whitespace-pre-wrap rounded-xl p-4 text-sm leading-7 ${
              isDark ? 'bg-slate-950/60 text-slate-200' : 'bg-slate-50/80 text-slate-800'
            }`}
          >
            {segments.map((seg, idx) => {
              if (!seg.item) {
                return <span key={idx}>{seg.text}</span>;
              }
              const item = seg.item;
              const isSelected = activeHighlightId === item.id;
              const isConfirmed = item.status === 'confirmed';

              return (
                <mark
                  key={item.id}
                  ref={(el) => {
                    markRefs.current[item.id] = el;
                  }}
                  onClick={() => setActiveHighlightId(isSelected ? null : item.id)}
                  title={`${isConfirmed ? 'Confirmed' : 'Unclear'}: ${item.title}`}
                  className={`cursor-pointer rounded px-1 py-0.5 transition-all ${
                    isConfirmed
                      ? isDark
                        ? 'bg-emerald-900/70 text-emerald-100 hover:bg-emerald-800'
                        : 'bg-emerald-100 text-emerald-950 hover:bg-emerald-200'
                      : isDark
                        ? 'bg-amber-900/70 text-amber-100 hover:bg-amber-800'
                        : 'bg-amber-100 text-amber-950 hover:bg-amber-200'
                  } ${isSelected ? 'ring-2 ring-offset-1 ring-[#147D5C] font-medium' : ''}`}
                >
                  {seg.text}
                </mark>
              );
            })}
          </div>
        )}

        {/* Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded bg-emerald-200 ring-1 ring-emerald-500/40 dark:bg-emerald-800" />
            <span>Confirmed verbatim quote</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded bg-amber-200 ring-1 ring-amber-500/40 dark:bg-amber-800" />
            <span>Unclear / subjective term</span>
          </div>
        </div>
      </div>
    </div>
  );
}
