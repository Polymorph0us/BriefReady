'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Filter,
  Loader2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { SAMPLE_REQUESTS } from '@briefready/core';
import { useBriefStore } from '@/store/useBriefStore';

const PROJECT_TYPES = [
  { id: 'auto', label: 'Auto' },
  { id: 'ecommerce', label: 'E-Commerce' },
  { id: 'saas', label: 'SaaS' },
  { id: 'marketing', label: 'Marketing' },
] as const;

const VAGUE_FILTERS = [
  { id: 'auto', label: 'Automatic', hint: 'Matches project type' },
  { id: 'ecommerce', label: 'Manual E-Commerce words' },
  { id: 'saas', label: 'Manual SaaS words' },
  { id: 'marketing', label: 'Manual Marketing words' },
] as const;

export function PasteCanvas() {
  const {
    rawText,
    setRawText,
    templateHint,
    setTemplateHint,
    vagueTermFilter,
    setVagueTermFilter,
    analyzeRawText,
    isAnalyzing,
    error,
    theme,
  } = useBriefStore();

  const isDark = theme === 'dark';
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!filtersOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (filterWrapperRef.current && !filterWrapperRef.current.contains(event.target as Node)) {
        setFiltersOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFiltersOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filtersOpen]);

  const charCount = rawText.length;
  const isOverLimit = charCount > 10000;
  const hasCustomFilter = templateHint !== 'auto' || vagueTermFilter !== 'auto';

  return (
    <div className="animate-stage-enter mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      {/* Editorial Hero */}
      <div className="mb-8 text-center sm:mb-10">
        <div
          className={`mb-4 inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] backdrop-blur-md ${
            isDark
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.12)]'
              : 'border-emerald-600/20 bg-white/70 text-[#147D5C] shadow-[0_4px_16px_-4px_rgba(20,125,92,0.14)]'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Zero Silent Assumptions</span>
        </div>

        <h1 className="font-serif text-3xl font-bold tracking-tight sm:text-[46px] sm:leading-[1.12]">
          Paste a request. Get an auditable brief.
        </h1>

        <p
          className={`mx-auto mt-3.5 max-w-xl text-sm leading-relaxed sm:text-base ${
            isDark ? 'text-slate-300' : 'text-slate-600'
          }`}
        >
          Drop in an email, chat log, or meeting notes. Every point lands in{' '}
          <strong className={isDark ? 'text-emerald-300' : 'text-[#147D5C]'}>Confirmed</strong> (with
          verbatim quote),{' '}
          <strong className={isDark ? 'text-amber-300' : 'text-amber-700'}>Unclear</strong>, or{' '}
          <strong className={isDark ? 'text-rose-300' : 'text-[#D13B47]'}>Missing (TBC)</strong>.
        </p>
      </div>

      {/* Main Paste Glass Container */}
      <div
        className={`relative rounded-3xl border p-5 backdrop-blur-2xl transition-colors sm:p-7 ${
          isDark
            ? 'border-white/12 bg-[#0d1729]/72 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.68)]'
            : 'border-white/80 bg-white/72 shadow-[0_20px_56px_-16px_rgba(15,23,42,0.11)]'
        }`}
      >
        {/* Top Bar: Samples & Filter Trigger */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`mr-0.5 text-xs font-medium ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Samples:
            </span>
            {SAMPLE_REQUESTS.map((sample) => {
              const isSelected = rawText === sample.text;
              return (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => setRawText(sample.text)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                    isSelected
                      ? 'border-[#147D5C] bg-[#147D5C] text-white shadow-[0_4px_16px_rgba(20,125,92,0.35)]'
                      : isDark
                        ? 'backdrop-blur-md border-white/12 bg-white/[0.06] text-slate-200 hover:scale-[1.03] hover:border-emerald-400/50 hover:bg-emerald-500/12 hover:text-white hover:shadow-[0_0_18px_rgba(16,185,129,0.22)]'
                        : 'backdrop-blur-md border-slate-200/85 bg-white/75 text-slate-700 hover:scale-[1.03] hover:border-emerald-500/50 hover:bg-white/95 hover:text-emerald-950 hover:shadow-[0_0_18px_rgba(20,125,92,0.18)]'
                  }`}
                >
                  {sample.label}
                </button>
              );
            })}
          </div>

          <div ref={filterWrapperRef} className="relative">
            <button
              type="button"
              aria-label="Open filters"
              aria-expanded={filtersOpen}
              aria-controls="brief-filters"
              title="Filters"
              onClick={() => setFiltersOpen((open) => !open)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                filtersOpen || hasCustomFilter
                  ? isDark
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.2)]'
                    : 'border-emerald-500/45 bg-emerald-500/10 text-[#147D5C] shadow-[0_0_14px_rgba(20,125,92,0.14)]'
                  : isDark
                    ? 'border-white/12 bg-white/[0.06] text-slate-300 hover:scale-[1.03] hover:border-emerald-400/45 hover:text-white'
                    : 'border-slate-200/85 bg-white/75 text-slate-600 hover:scale-[1.03] hover:border-emerald-500/45 hover:text-slate-900'
              }`}
            >
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Filters</span>
              {hasCustomFilter && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              )}
            </button>

            {filtersOpen && (
              <div
                id="brief-filters"
                role="dialog"
                aria-label="Analysis filters"
                className={`animate-stage-enter absolute right-0 top-full z-20 mt-2.5 w-72 rounded-2xl border p-4 backdrop-blur-2xl sm:w-80 ${
                  isDark
                    ? 'border-white/15 bg-[#0b1526]/90 text-slate-100 shadow-[0_24px_48px_-12px_rgba(0,0,0,0.8)]'
                    : 'border-white/85 bg-white/85 text-slate-900 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.18)]'
                }`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#147D5C] dark:text-emerald-400">
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Project type</span>
                  </div>
                  {hasCustomFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateHint('auto');
                        setVagueTermFilter('auto');
                      }}
                      className="text-[11px] font-medium text-slate-400 hover:text-[#147D5C] dark:hover:text-emerald-300"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {PROJECT_TYPES.map((tpl) => {
                    const selected = templateHint === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setTemplateHint(tpl.id)}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium backdrop-blur-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                          selected
                            ? 'border-[#147D5C] bg-[#147D5C] text-white shadow-[0_4px_14px_rgba(20,125,92,0.35)]'
                            : isDark
                              ? 'border-white/10 bg-white/[0.05] text-slate-200 hover:scale-[1.02] hover:border-emerald-400/55 hover:bg-emerald-500/12 hover:shadow-[0_0_14px_rgba(16,185,129,0.2)]'
                              : 'border-slate-200/80 bg-white/75 text-slate-700 hover:scale-[1.02] hover:border-emerald-500/55 hover:bg-white hover:shadow-[0_0_14px_rgba(20,125,92,0.16)]'
                        }`}
                      >
                        <span>{tpl.label}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>

                <p
                  className={`mb-2.5 mt-4 text-[11px] font-semibold uppercase tracking-wider ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Vague-word filter
                </p>

                <div className="grid gap-2">
                  {VAGUE_FILTERS.map((option) => {
                    const selected = vagueTermFilter === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setVagueTermFilter(option.id)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium backdrop-blur-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                          selected
                            ? 'border-[#147D5C] bg-[#147D5C] text-white shadow-[0_4px_14px_rgba(20,125,92,0.35)]'
                            : isDark
                              ? 'border-white/10 bg-white/[0.05] text-slate-200 hover:scale-[1.02] hover:border-emerald-400/55 hover:bg-emerald-500/12 hover:shadow-[0_0_14px_rgba(16,185,129,0.2)]'
                              : 'border-slate-200/80 bg-white/75 text-slate-700 hover:scale-[1.02] hover:border-emerald-500/55 hover:bg-white hover:shadow-[0_0_14px_rgba(20,125,92,0.16)]'
                        }`}
                      >
                        <div>
                          <div>{option.label}</div>
                          {'hint' in option && option.hint && (
                            <div
                              className={`text-[10px] ${
                                selected
                                  ? 'text-emerald-100'
                                  : isDark
                                    ? 'text-slate-400'
                                    : 'text-slate-500'
                              }`}
                            >
                              {option.hint}
                            </div>
                          )}
                        </div>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Frosted Textarea */}
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={7}
          aria-label="Client request text"
          placeholder='e.g. "Hi! We need a modern, sleek e-commerce website built quickly for our artisanal bakery business. We want customers to view our menu, order fresh sourdough online, and have it delivered. Need it done ASAP!"'
          className={`w-full resize-y rounded-2xl border p-4 text-sm leading-relaxed outline-none backdrop-blur-md transition-all duration-200 focus:ring-2 sm:p-5 ${
            isDark
              ? 'border-white/12 bg-slate-950/60 text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/70 focus:bg-slate-950/80 focus:ring-emerald-500/20'
              : 'border-slate-200/80 bg-white/65 text-slate-900 placeholder:text-slate-400 focus:border-[#147D5C] focus:bg-white/95 focus:ring-[#147D5C]/20'
          }`}
        />

        {error && (
          <div
            role="alert"
            className="mt-3.5 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-700 backdrop-blur-md dark:border-rose-500/40 dark:bg-rose-950/45 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs">
            <span
              className={
                isOverLimit
                  ? 'font-semibold text-rose-500'
                  : isDark
                    ? 'text-slate-400'
                    : 'text-slate-500'
              }
            >
              {charCount.toLocaleString()} / 10,000 characters
            </span>
            {rawText.trim().length > 0 && (
              <button
                type="button"
                onClick={() => setRawText('')}
                className={`rounded-lg px-2 py-0.5 text-xs font-medium transition hover:underline ${
                  isDark
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!rawText.trim() && (
              <button
                type="button"
                onClick={() => analyzeRawText(SAMPLE_REQUESTS[0].text)}
                disabled={isAnalyzing}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-medium backdrop-blur-md transition-all duration-200 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                  isDark
                    ? 'border-white/14 bg-white/[0.06] text-slate-200 hover:border-emerald-400/45 hover:bg-white/[0.11] hover:shadow-[0_0_16px_rgba(16,185,129,0.16)]'
                    : 'border-slate-200/85 bg-white/80 text-slate-700 hover:border-emerald-500/45 hover:bg-white hover:shadow-[0_4px_16px_rgba(20,125,92,0.12)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#147D5C] dark:text-emerald-400" />
                <span>Run Bakery Demo</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => analyzeRawText()}
              disabled={isAnalyzing || isOverLimit}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#147D5C] to-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_24px_-4px_rgba(20,125,92,0.45)] transition-all duration-200 hover:scale-[1.02] hover:from-emerald-600 hover:to-emerald-500 hover:shadow-[0_10px_28px_-4px_rgba(20,125,92,0.55)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <span>Analyze Request</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>

        <p className={`mt-4 text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Pasted requests (redacted of contact details) are sent to the BriefReady server and, when
          hybrid mode is enabled, processed by Groq (Zero Data Retention) or a configured secondary
          fallback AI provider. Local browser history is opt-in and auto-expires after 7 days.
        </p>
      </div>

      {/* Classification Explanation Glass Cards */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {/* CONFIRMED */}
        <div
          className={`group rounded-2xl border p-5 backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 ${
            isDark
              ? 'border-emerald-500/28 bg-emerald-500/[0.08] shadow-[0_8px_28px_-10px_rgba(16,185,129,0.22)] hover:border-emerald-400/50 hover:shadow-[0_12px_32px_-8px_rgba(16,185,129,0.3)]'
              : 'border-emerald-500/25 bg-emerald-500/[0.07] shadow-[0_8px_28px_-10px_rgba(20,125,92,0.16)] hover:border-emerald-500/45 hover:shadow-[0_12px_32px_-8px_rgba(20,125,92,0.24)]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                isDark
                  ? 'border-emerald-400/35 bg-emerald-500/20 text-emerald-300'
                  : 'border-emerald-500/30 bg-emerald-500/15 text-[#147D5C]'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-sm font-semibold tracking-tight text-[#147D5C] dark:text-emerald-300">
              Confirmed
            </h2>
          </div>
          <p className={`mt-3 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Stated in the request. Cites the client&apos;s verbatim quote.
          </p>
        </div>

        {/* UNCLEAR */}
        <div
          className={`group rounded-2xl border p-5 backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 ${
            isDark
              ? 'border-amber-500/28 bg-amber-500/[0.08] shadow-[0_8px_28px_-10px_rgba(245,158,11,0.2)] hover:border-amber-400/50 hover:shadow-[0_12px_32px_-8px_rgba(245,158,11,0.28)]'
              : 'border-amber-500/30 bg-amber-500/[0.08] shadow-[0_8px_28px_-10px_rgba(227,158,43,0.16)] hover:border-amber-500/50 hover:shadow-[0_12px_32px_-8px_rgba(227,158,43,0.24)]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                isDark
                  ? 'border-amber-400/35 bg-amber-500/20 text-amber-300'
                  : 'border-amber-500/35 bg-amber-500/15 text-amber-700'
              }`}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-sm font-semibold tracking-tight text-amber-700 dark:text-amber-300">
              Unclear
            </h2>
          </div>
          <p className={`mt-3 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Subjective wording (&ldquo;modern&rdquo;, &ldquo;ASAP&rdquo;), flagged with what to define.
          </p>
        </div>

        {/* MISSING (TBC) */}
        <div
          className={`group rounded-2xl border p-5 backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 ${
            isDark
              ? 'border-rose-500/28 bg-rose-500/[0.08] shadow-[0_8px_28px_-10px_rgba(244,63,94,0.22)] hover:border-rose-400/50 hover:shadow-[0_12px_32px_-8px_rgba(244,63,94,0.3)]'
              : 'border-rose-500/25 bg-rose-500/[0.07] shadow-[0_8px_28px_-10px_rgba(209,59,71,0.16)] hover:border-rose-500/45 hover:shadow-[0_12px_32px_-8px_rgba(209,59,71,0.24)]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                isDark
                  ? 'border-rose-400/35 bg-rose-500/20 text-rose-300'
                  : 'border-rose-500/30 bg-rose-500/15 text-[#D13B47]'
              }`}
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-sm font-semibold tracking-tight text-[#D13B47] dark:text-rose-300">
              Missing (TBC)
            </h2>
          </div>
          <p className={`mt-3 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Core decisions never mentioned, ready as copyable client questions.
          </p>
        </div>
      </div>
    </div>
  );
}
