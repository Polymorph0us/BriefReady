'use client';

import { ArrowRight, Loader2, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { SAMPLE_REQUESTS } from '@/lib/brief/samples';
import { useBriefStore } from '@/store/useBriefStore';

export function PasteCanvas() {
  const {
    rawText,
    setRawText,
    templateHint,
    setTemplateHint,
    vagueTermTemplates,
    selectedVagueTermTemplateId,
    saveVagueTermTemplate,
    selectVagueTermTemplate,
    deleteVagueTermTemplate,
    analyzeRawText,
    isAnalyzing,
    error,
    theme,
  } = useBriefStore();
  const [vagueTemplateName, setVagueTemplateName] = useState('');
  const [vagueTermsInput, setVagueTermsInput] = useState('');
  const [vagueTermsError, setVagueTermsError] = useState<string | null>(null);
  const isDark = theme === 'dark';

  const charCount = rawText.length;
  const isOverLimit = charCount > 10000;
  const selectedVagueTemplate = vagueTermTemplates.find(
    (template) => template.id === selectedVagueTermTemplateId
  );

  const saveVagueTerms = () => {
    const terms = vagueTermsInput.split(/[\n,]/).map((term) => term.trim()).filter(Boolean);
    if (terms.length === 0 || terms.length > 30 || terms.some((term) => term.length > 60)) {
      setVagueTermsError('Add 1 to 30 terms, with no term longer than 60 characters.');
      return;
    }
    if (!saveVagueTermTemplate(vagueTemplateName, terms)) {
      setVagueTermsError('Enter a name for this term list.');
      return;
    }
    setVagueTemplateName('');
    setVagueTermsInput('');
    setVagueTermsError(null);
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      {/* Editorial Hero */}
      <div className="mb-8 text-center">
        <div
          className={`mb-2.5 text-[11px] font-semibold uppercase tracking-[0.2em] ${
            isDark ? 'text-emerald-400' : 'text-[#147D5C]'
          }`}
        >
          Zero Silent Assumptions
        </div>
        <h1 className="font-serif text-3xl font-bold tracking-tight sm:text-[42px] sm:leading-[1.12]">
          Paste a request. Get an auditable brief.
        </h1>
        <p className={`mx-auto mt-3 max-w-xl text-sm sm:text-base ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
          Drop in an email, chat log, or meeting notes. Every point lands in{' '}
          <strong>Confirmed</strong> (with verbatim quote), <strong>Unclear</strong>, or{' '}
          <strong>Missing (TBC)</strong>.
        </p>
      </div>

      {/* Main Paste Card */}
      <div
        className={`rounded-2xl border p-5 shadow-xs sm:p-6 ${
          isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`mr-1 text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Samples:
            </span>
            {SAMPLE_REQUESTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => setRawText(sample.text)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  rawText === sample.text
                    ? 'bg-[#147D5C] text-white'
                    : isDark
                      ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                {sample.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'ecommerce', label: 'E-Commerce' },
                { id: 'saas', label: 'SaaS' },
                { id: 'marketing', label: 'Marketing' },
              ] as const
            ).map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setTemplateHint(tpl.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  templateHint === tpl.id
                    ? isDark
                      ? 'bg-[#102B23] text-white'
                      : 'bg-white text-slate-900 shadow-2xs'
                    : isDark
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <div className={`mb-4 rounded-xl border p-3 ${isDark ? 'border-slate-700 bg-slate-950/50' : 'border-slate-200 bg-slate-50/70'}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <label htmlFor="vague-term-template" className="text-xs font-semibold">Custom vague-term list</label>
              <p className={`mt-0.5 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Optional. No list is selected by default.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                id="vague-term-template"
                value={selectedVagueTermTemplateId ?? ''}
                onChange={(event) => selectVagueTermTemplate(event.target.value || null)}
                className={`max-w-48 rounded-lg border px-2.5 py-1.5 text-xs ${isDark ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}
              >
                <option value="">No custom list</option>
                {vagueTermTemplates.map((template) => (
                  <option key={template.id} value={template.id}>{template.name}</option>
                ))}
              </select>
              {selectedVagueTemplate && (
                <button
                  type="button"
                  onClick={() => deleteVagueTermTemplate(selectedVagueTemplate.id)}
                  aria-label={`Delete ${selectedVagueTemplate.name} term list`}
                  className={`rounded-lg p-1.5 text-rose-600 ${isDark ? 'hover:bg-slate-800' : 'hover:bg-rose-50'}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Term list name"
              value={vagueTemplateName}
              onChange={(event) => setVagueTemplateName(event.target.value)}
              placeholder="List name"
              className={`min-w-32 flex-1 rounded-lg border px-2.5 py-2 text-xs ${isDark ? 'border-slate-700 bg-slate-900 text-slate-200 placeholder:text-slate-500' : 'border-slate-200 bg-white text-slate-800 placeholder:text-slate-400'}`}
            />
            <textarea
              aria-label="Vague terms separated by commas or new lines"
              value={vagueTermsInput}
              onChange={(event) => setVagueTermsInput(event.target.value)}
              placeholder="Terms, separated by commas"
              rows={1}
              className={`min-w-48 flex-[2] resize-y rounded-lg border px-2.5 py-2 text-xs ${isDark ? 'border-slate-700 bg-slate-900 text-slate-200 placeholder:text-slate-500' : 'border-slate-200 bg-white text-slate-800 placeholder:text-slate-400'}`}
            />
            <button
              type="button"
              onClick={saveVagueTerms}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#147D5C] px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Save className="h-3.5 w-3.5" /> Save list
            </button>
          </div>
          {vagueTermsError && <p role="alert" className="mt-2 text-[11px] text-rose-600">{vagueTermsError}</p>}
          {selectedVagueTemplate && (
            <p className={`mt-2 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Selected: {selectedVagueTemplate.terms.join(', ')}
            </p>
          )}
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={7}
          placeholder='e.g. "Hi! We need a modern, sleek e-commerce website built quickly for our artisanal bakery business. We want customers to view our menu, order fresh sourdough online, and have it delivered. Need it done ASAP!"'
          className={`w-full resize-y rounded-xl border p-4 text-sm leading-relaxed outline-none transition focus:ring-2 ${
            isDark
              ? 'border-slate-700 bg-slate-950 text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:ring-emerald-500/20'
              : 'border-slate-200 bg-slate-50/60 text-slate-900 placeholder:text-slate-400 focus:border-[#147D5C] focus:bg-white focus:ring-[#147D5C]/20'
          }`}
        />

        {error && (
          <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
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
              className="inline-flex items-center gap-2 rounded-xl bg-[#147D5C] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing...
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

        <p className={`mt-3 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Runs locally via the built-in Rule Engine by default; when <code className="font-mono">GROQ_API_KEY</code> is configured on the server, Groq (<code className="font-mono">openai/gpt-oss-20b</code>) is used for hybrid extraction. Analyzed briefs are saved in your browser&apos;s <code className="font-mono">localStorage</code>.
        </p>
      </div>

      {/* Three-Bucket Promise */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div
          className={`rounded-xl border p-4 ${
            isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <span className="inline-block rounded-full bg-[#147D5C] px-3 py-0.5 text-xs font-semibold text-white">
            Confirmed
          </span>
          <p className={`mt-2.5 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Stated in the request. Cites the client&apos;s verbatim quote.
          </p>
        </div>

        <div
          className={`rounded-xl border p-4 ${
            isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <span className="inline-block rounded-full bg-[#E39E2B] px-3 py-0.5 text-xs font-semibold text-white">
            Unclear
          </span>
          <p className={`mt-2.5 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Subjective wording (&ldquo;modern&rdquo;, &ldquo;ASAP&rdquo;), flagged with what to define.
          </p>
        </div>

        <div
          className={`rounded-xl border p-4 ${
            isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
          }`}
        >
          <span className="inline-block rounded-full bg-[#D13B47] px-3 py-0.5 text-xs font-semibold text-white">
            Missing (TBC)
          </span>
          <p className={`mt-2.5 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            Core decisions never mentioned, ready as copyable client questions.
          </p>
        </div>

        <p className={`mt-3 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Runs locally via the built-in Rule Engine by default; when <code className="font-mono">GROQ_API_KEY</code> is configured on the server, Groq (<code className="font-mono">openai/gpt-oss-20b</code>) is used for hybrid extraction. Analyzed briefs are saved in your browser&apos;s <code className="font-mono">localStorage</code>.
        </p>
      </div>
    </div>
  );
}
