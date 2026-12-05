'use client';

import { ArrowRight, Loader2 } from 'lucide-react';
import { SAMPLE_REQUESTS } from '@/lib/brief/samples';
import { useBriefStore } from '@/store/useBriefStore';

export function PasteCanvas() {
  const { rawText, setRawText, templateHint, setTemplateHint, analyzeRawText, isAnalyzing, error, theme } = useBriefStore();
  const isDark = theme === 'dark';

  const charCount = rawText.length;
  const isOverLimit = charCount > 10000;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      {/* Hero Banner */}
      <div className="mb-8 text-center">
        <h1 className="font-serif text-3xl font-bold tracking-tight sm:text-[42px] sm:leading-[1.12]">
          Paste a request. Get an auditable brief.
        </h1>
        <p className={`mx-auto mt-3 max-w-xl text-sm sm:text-base ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
          Every point lands in <strong>Confirmed</strong> (with verbatim quote),{' '}
          <strong>Unclear</strong>, or <strong>Missing (TBC)</strong>—never guessed.
        </p>
      </div>

      {/* Paste Card */}
      <div
        className={`rounded-2xl border p-5 sm:p-6 ${
          isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200/90 bg-white'
        }`}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`mr-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Samples:
            </span>
            {SAMPLE_REQUESTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => setRawText(sample.text)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  rawText === sample.text
                    ? 'bg-[#147D5C] text-white'
                    : isDark
                      ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {sample.label}
              </button>
            ))}
          </div>

          <select
            value={templateHint}
            onChange={(e) =>
              setTemplateHint(e.target.value as 'auto' | 'ecommerce' | 'saas' | 'marketing')
            }
            aria-label="Brief template"
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium outline-none ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-200'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <option value="auto">Template: Auto-Detect</option>
            <option value="ecommerce">Template: E-Commerce</option>
            <option value="saas">Template: SaaS / Portal</option>
            <option value="marketing">Template: Marketing / Redesign</option>
          </select>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={8}
          placeholder='e.g. "Hi! We need a modern, sleek e-commerce website built quickly for our artisanal bakery business. We want customers to view our menu, order fresh sourdough online, and have it delivered. Need it done ASAP!"'
          className={`w-full resize-y rounded-xl border p-4 text-sm leading-relaxed outline-none transition focus:ring-2 ${
            isDark
              ? 'border-slate-700 bg-slate-950 text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-emerald-500/20'
              : 'border-slate-200 bg-slate-50/70 text-slate-900 placeholder:text-slate-400 focus:border-[#147D5C] focus:bg-white focus:ring-[#147D5C]/20'
          }`}
        />

        {error && (
          <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs">
            <span className={isOverLimit ? 'font-semibold text-rose-500' : isDark ? 'text-slate-400' : 'text-slate-500'}>
              {charCount.toLocaleString()} / 10,000 characters
            </span>
            {rawText.trim().length > 0 && (
              <button
                type="button"
                onClick={() => setRawText('')}
                className="text-slate-400 underline-offset-2 hover:text-slate-600 hover:underline dark:hover:text-slate-200"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {!rawText.trim() && (
              <button
                type="button"
                onClick={() => analyzeRawText(SAMPLE_REQUESTS[0].text)}
                disabled={isAnalyzing}
                className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Run Bakery Demo
              </button>
            )}

            <button
              type="button"
              onClick={() => analyzeRawText()}
              disabled={isAnalyzing || isOverLimit}
              className="inline-flex items-center gap-2 rounded-xl bg-[#147D5C] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Auditing Request...
                </>
              ) : (
                <>
                  Analyze Request
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Three-Bucket Promise */}
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <div
          className={`rounded-xl border p-5 ${
            isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="mb-2.5 inline-block rounded-full bg-[#147D5C] px-3 py-0.5 text-xs font-semibold text-white">
            Confirmed
          </div>
          <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Explicitly stated in the request. Every confirmed item cites and links to the client&apos;s{' '}
            <strong>verbatim quote</strong>.
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="mb-2.5 inline-block rounded-full bg-[#E39E2B] px-3 py-0.5 text-xs font-semibold text-white">
            Unclear
          </div>
          <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Subjective buzzwords like <em>&ldquo;modern&rdquo;</em>, <em>&ldquo;simple&rdquo;</em>, or{' '}
            <em>&ldquo;ASAP&rdquo;</em> flagged with what concrete metric needs defining.
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="mb-2.5 inline-block rounded-full bg-[#D13B47] px-3 py-0.5 text-xs font-semibold text-white">
            Missing (TBC)
          </div>
          <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Critical decisions never mentioned (payments, delivery rules, assets, deadline)—ready as a
            copyable client questionnaire.
          </p>
        </div>
      </div>
    </div>
  );
}
