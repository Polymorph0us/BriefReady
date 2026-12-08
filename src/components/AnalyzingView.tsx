'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileSearch,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { AnalysisPhase, useBriefStore } from '@/store/useBriefStore';

const ANALYSIS_STAGES = [
  { id: 'reading', label: 'Reading client request' },
  { id: 'extracting', label: 'Extracting requirements' },
  { id: 'confirmed', label: 'Identifying confirmed statements' },
  { id: 'vague', label: 'Detecting vague terminology' },
  { id: 'missing', label: 'Identifying missing decisions' },
  { id: 'preparing', label: 'Preparing the auditable brief' },
] as const;

function getPhaseFloorIndex(phase: AnalysisPhase): number {
  switch (phase) {
    case 'reading':
      return 0;
    case 'extracting':
      return 1;
    case 'verifying':
      return 4;
    case 'finalizing':
      return 5;
    default:
      return 0;
  }
}

export function AnalyzingView() {
  const {
    rawText,
    templateHint,
    vagueTermFilter,
    analysisPhase,
    error,
    analyzeRawText,
    resetToPaste,
    theme,
  } = useBriefStore();

  const isDark = theme === 'dark';
  const [pulseStep, setPulseStep] = useState(0);

  // Advance visual stage focus softly while extraction is in flight, capped before finalization
  useEffect(() => {
    if (analysisPhase !== 'extracting') return;
    const interval = setInterval(() => {
      setPulseStep((prev) => (prev < 4 ? prev + 1 : prev));
    }, 900);
    return () => clearInterval(interval);
  }, [analysisPhase]);

  const floorIdx = getPhaseFloorIndex(analysisPhase);
  const activeIndex =
    analysisPhase === 'extracting' ? Math.max(floorIdx, Math.min(4, 1 + pulseStep)) : floorIdx;

  const previewText =
    rawText.trim().length > 360 ? `${rawText.trim().slice(0, 360)}…` : rawText.trim();

  return (
    <div className="animate-stage-enter mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-16">
      <div
        className={`relative overflow-hidden rounded-3xl border p-6 backdrop-blur-2xl sm:p-8 ${
          isDark
            ? 'border-white/12 bg-[#0d1729]/75 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)]'
            : 'border-white/75 bg-white/75 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.12)]'
        }`}
      >
        {/* Subtle ambient header glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-500/15 blur-3xl"
        />

        <div className="relative">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#147D5C] dark:text-emerald-300">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              <span>Audit Engine Active</span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <span
                className={`rounded-full border px-2.5 py-0.5 font-medium ${
                  isDark
                    ? 'border-white/10 bg-white/5 text-slate-300'
                    : 'border-slate-200/80 bg-white/70 text-slate-600'
                }`}
              >
                Scope: {templateHint === 'auto' ? 'Auto' : templateHint}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-medium ${
                  isDark
                    ? 'border-white/10 bg-white/5 text-slate-300'
                    : 'border-slate-200/80 bg-white/70 text-slate-600'
                }`}
              >
                Filter: {vagueTermFilter === 'auto' ? 'Auto' : vagueTermFilter}
              </span>
            </div>
          </div>

          <h1 className="font-serif text-3xl font-bold tracking-tight sm:text-4xl">
            Analyzing Request
          </h1>
          <p className={`mt-2 text-sm ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Verifying verbatim client quotes, flagging subjective language, and surfacing missing project decisions.
          </p>

          {/* Indeterminate / Active Scanning Progress Bar */}
          <div
            aria-hidden="true"
            className={`mt-5 h-1.5 w-full overflow-hidden rounded-full ${
              isDark ? 'bg-slate-800/90' : 'bg-slate-200/80'
            }`}
          >
            <div className="animate-indeterminate h-full w-2/5 rounded-full bg-gradient-to-r from-emerald-400 via-[#147D5C] to-teal-400 shadow-[0_0_12px_rgba(20,125,92,0.65)]" />
          </div>

          {/* Live Text Scanning Preview */}
          <div
            className={`relative mt-6 overflow-hidden rounded-2xl border p-4 backdrop-blur-md ${
              isDark
                ? 'border-white/10 bg-slate-950/65 text-slate-300'
                : 'border-slate-200/80 bg-white/70 text-slate-700'
            }`}
          >
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#147D5C] dark:text-emerald-400">
              <FileSearch className="h-3.5 w-3.5" />
              <span>Scanning Source Text</span>
            </div>

            <p className="relative z-10 line-clamp-4 font-sans text-xs leading-relaxed opacity-85 sm:text-[13px]">
              {previewText}
            </p>

            {/* Moving Scanning Line */}
            <div
              aria-hidden="true"
              className="animate-scan-beam pointer-events-none absolute inset-x-0 top-0 z-20 h-10 bg-gradient-to-b from-transparent via-emerald-400/20 to-emerald-500/35 border-b border-emerald-400/60"
            />
          </div>

          {/* Sequential Analysis Stages */}
          <div className="mt-6 grid gap-2.5 sm:grid-cols-2" aria-live="polite">
            {ANALYSIS_STAGES.map((stage, idx) => {
              const isCompleted = idx < activeIndex;
              const isCurrent = idx === activeIndex;

              return (
                <div
                  key={stage.id}
                  style={{ animationDelay: `${idx * 65}ms` }}
                  className={`animate-stage-enter flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-xs transition-all duration-300 backdrop-blur-md ${
                    isCurrent
                      ? isDark
                        ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.18)]'
                        : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-950 shadow-[0_0_18px_rgba(20,125,92,0.12)]'
                      : isCompleted
                        ? isDark
                          ? 'border-emerald-500/25 bg-emerald-950/35 text-emerald-300'
                          : 'border-emerald-500/20 bg-white/70 text-emerald-800'
                        : isDark
                          ? 'border-white/8 bg-white/[0.03] text-slate-400'
                          : 'border-slate-200/70 bg-white/45 text-slate-400'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      isCompleted
                        ? 'border-emerald-500 bg-[#147D5C] text-white'
                        : isCurrent
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-[#147D5C] dark:text-emerald-300'
                          : isDark
                            ? 'border-white/10 bg-white/5 text-slate-500'
                            : 'border-slate-200 bg-slate-100/80 text-slate-400'
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    ) : isCurrent ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    )}
                  </span>

                  <span className={isCurrent ? 'font-semibold' : isCompleted ? 'font-medium' : ''}>
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>

          {error && (
            <div
              role="alert"
              className={`mt-6 flex flex-col justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center ${
                isDark
                  ? 'border-rose-500/40 bg-rose-950/40 text-rose-200'
                  : 'border-rose-300 bg-rose-50/90 text-rose-800'
              }`}
            >
              <div className="flex items-start gap-2.5 text-xs font-medium">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <span>{error}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetToPaste}
                  className="rounded-xl border border-current/25 px-3 py-1.5 text-xs font-medium transition hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Back to Paste
                </button>
                <button
                  type="button"
                  onClick={() => analyzeRawText()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
