'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, RefreshCw, X } from 'lucide-react';
import { RequirementItem } from '@briefready/contracts';
import { useBriefStore } from '@/store/useBriefStore';

interface SpanSegment {
  text: string;
  item?: RequirementItem;
}

function buildTextSegments(
  rawText: string,
  items: RequirementItem[],
  priorityId: string | null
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
      if (a.id === priorityId) return -1;
      if (b.id === priorityId) return 1;
      return (a.quoteStart ?? 0) - (b.quoteStart ?? 0);
    });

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
    hoveredHighlightId,
    setActiveHighlightId,
    setHoveredHighlightId,
    setActiveTab,
    analyzeRawText,
    isAnalyzing,
    error,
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
    return buildTextSegments(
      currentBrief.rawText,
      currentBrief.items,
      hoveredHighlightId ?? activeHighlightId
    );
  }, [currentBrief, activeHighlightId, hoveredHighlightId]);

  if (!currentBrief) return null;

  const isDark = theme === 'dark';

  const handleSelectMark = (itemId: string) => {
    const nextSelected = activeHighlightId === itemId ? null : itemId;
    setActiveHighlightId(nextSelected);
    if (nextSelected) {
      setActiveTab('brief');
    }
  };

  return (
    <div
      className={`flex h-full flex-col rounded-3xl border backdrop-blur-2xl transition-colors ${
        isDark
          ? 'border-white/12 bg-[#0d1729]/72 shadow-[0_20px_56px_-14px_rgba(0,0,0,0.68)]'
          : 'border-white/80 bg-white/74 shadow-[0_20px_52px_-16px_rgba(15,23,42,0.1)]'
      }`}
    >
      {/* Panel Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 ${
          isDark ? 'border-white/10' : 'border-slate-200/70'
        }`}
      >
        <div>
          <h2
            className={`text-xs font-bold uppercase tracking-[0.14em] ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            Original Client Request
          </h2>
          <p className={`mt-0.5 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Hover or click highlighted text to inspect the linked item
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setDraftText(currentBrief.rawText);
            setIsEditingRaw((v) => !v);
          }}
          className={`no-print inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            isEditingRaw
              ? isDark
                ? 'border border-white/15 bg-white/10 text-slate-200 hover:bg-white/15'
                : 'border border-slate-200 bg-white/90 text-slate-700 hover:bg-slate-100'
              : 'bg-[#147D5C] text-white shadow-[0_6px_18px_-4px_rgba(20,125,92,0.45)] hover:scale-[1.02] hover:bg-emerald-500 hover:shadow-[0_0_22px_rgba(20,125,92,0.45)]'
          }`}
        >
          {isEditingRaw ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel</span>
            </>
          ) : (
            <>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit &amp; Re-analyze</span>
            </>
          )}
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 p-5">
        {error && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/45 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {isEditingRaw ? (
          <div className="space-y-3">
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={10}
              aria-label="Edit client request text"
              className={`w-full rounded-2xl border p-3.5 text-sm leading-relaxed outline-none backdrop-blur-md transition focus:ring-2 ${
                isDark
                  ? 'border-white/15 bg-slate-950/70 text-slate-100 focus:border-emerald-400 focus:ring-emerald-500/25'
                  : 'border-slate-200/80 bg-white/75 text-slate-900 focus:border-[#147D5C] focus:bg-white focus:ring-[#147D5C]/20'
              }`}
            />
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] ${
                  draftText.trim().length > 10000
                    ? 'font-semibold text-rose-500'
                    : isDark
                      ? 'text-slate-400'
                      : 'text-slate-500'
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-4px_rgba(20,125,92,0.45)] transition-all hover:bg-emerald-500 hover:shadow-[0_0_20px_rgba(20,125,92,0.42)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                <span>Re-analyze Brief</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className={`whitespace-pre-wrap rounded-2xl border p-4 text-sm leading-7 backdrop-blur-md ${
              isDark
                ? 'border-white/8 bg-slate-950/55 text-slate-200'
                : 'border-slate-200/70 bg-white/60 text-slate-800'
            }`}
          >
            {segments.map((seg, idx) => {
              if (!seg.item) {
                return <span key={idx}>{seg.text}</span>;
              }
              const item = seg.item;
              const isSelected = activeHighlightId === item.id;
              const isHovered = hoveredHighlightId === item.id;
              const isConfirmed = item.status === 'confirmed';

              return (
                <mark
                  key={item.id}
                  ref={(el) => {
                    markRefs.current[item.id] = el;
                  }}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectMark(item.id)}
                  onMouseEnter={() => setHoveredHighlightId(item.id)}
                  onMouseLeave={() => {
                    if (hoveredHighlightId === item.id) {
                      setHoveredHighlightId(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectMark(item.id);
                    }
                  }}
                  title={`${isConfirmed ? 'Confirmed' : 'Unclear'}: ${item.title}`}
                  className={`cursor-pointer rounded-md px-1 py-0.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${
                    isConfirmed
                      ? isDark
                        ? `${
                            isSelected || isHovered
                              ? 'bg-emerald-700/90 text-white shadow-[0_0_14px_rgba(16,185,129,0.45)]'
                              : 'bg-emerald-900/65 text-emerald-100 hover:bg-emerald-700/85 hover:text-white'
                          } focus-visible:ring-emerald-400`
                        : `${
                            isSelected || isHovered
                              ? 'bg-emerald-300/90 text-emerald-950 shadow-[0_0_12px_rgba(20,125,92,0.3)]'
                              : 'bg-emerald-200/75 text-emerald-950 hover:bg-emerald-300/85'
                          } focus-visible:ring-[#147D5C]`
                      : isDark
                        ? `${
                            isSelected || isHovered
                              ? 'bg-amber-600/85 text-white shadow-[0_0_14px_rgba(245,158,11,0.45)]'
                              : 'bg-amber-900/65 text-amber-100 hover:bg-amber-700/85 hover:text-white'
                          } focus-visible:ring-amber-400`
                        : `${
                            isSelected || isHovered
                              ? 'bg-amber-300/95 text-amber-950 shadow-[0_0_12px_rgba(227,158,43,0.35)]'
                              : 'bg-amber-200/75 text-amber-950 hover:bg-amber-300/90'
                          } focus-visible:ring-amber-500`
                  } ${
                    isSelected
                      ? isConfirmed
                        ? 'font-medium ring-2 ring-[#147D5C] ring-offset-1 dark:ring-emerald-400'
                        : 'font-medium ring-2 ring-[#E39E2B] ring-offset-1 dark:ring-amber-400'
                      : isHovered
                        ? isConfirmed
                          ? 'ring-1 ring-[#147D5C]/60'
                          : 'ring-1 ring-[#E39E2B]/70'
                        : ''
                  }`}
                >
                  {seg.text}
                </mark>
              );
            })}
          </div>
        )}

        {/* Legend */}
        <div
          className={`mt-4 flex flex-wrap items-center gap-3 text-[11px] ${
            isDark ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500" />
            <span className="font-medium text-emerald-800 dark:text-emerald-300">
              Confirmed verbatim quote
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500" />
            <span className="font-medium text-amber-800 dark:text-amber-300">
              Unclear / subjective term
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
