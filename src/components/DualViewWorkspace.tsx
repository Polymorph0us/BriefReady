'use client';

import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  Download,
  Plus,
  Printer,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { formatBriefAsMarkdown, formatClientQuestionnaire } from '@/lib/brief/exportBrief';
import { RequirementCategory, RequirementStatus } from '@/lib/brief/schema';
import { useBriefStore } from '@/store/useBriefStore';
import { RawTextViewer } from './RawTextViewer';
import { RequirementCard } from './RequirementCard';

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }
}

export function DualViewWorkspace() {
  const {
    currentBrief,
    activeTab,
    setActiveTab,
    activeHighlightId,
    setActiveHighlightId,
    updateProjectTitle,
    addItem,
    toggleDeliverable,
    addDeliverable,
    toggleQuestion,
    updateQuestionText,
    theme,
  } = useBriefStore();

  const [copyFeedback, setCopyFeedback] = useState<'copied' | 'empty' | null>(null);
  const [copiedQuestionId, setCopiedQuestionId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newStatus, setNewStatus] = useState<RequirementStatus>('confirmed');
  const [newCategory, setNewCategory] = useState<RequirementCategory>('Feature');
  const [newQuote, setNewQuote] = useState('');
  const [newReason, setNewReason] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newDelivText, setNewDelivText] = useState('');

  if (!currentBrief) return null;

  const isDark = theme === 'dark';
  const confirmed = currentBrief.items.filter((i) => i.status === 'confirmed');
  const unclear = currentBrief.items.filter((i) => i.status === 'unclear');
  const missing = currentBrief.items.filter((i) => i.status === 'missing');
  const includedQuestionsCount = currentBrief.questions.filter((q) => q.included).length;

  const handleCopyAllQuestions = async () => {
    if (includedQuestionsCount === 0) {
      setCopyFeedback('empty');
      setTimeout(() => setCopyFeedback(null), 2500);
      return;
    }
    const text = formatClientQuestionnaire(currentBrief);
    await copyTextToClipboard(text);
    setCopyFeedback('copied');
    setTimeout(() => setCopyFeedback(null), 2000);
  };

  const handleCopySingleQuestion = async (id: string, questionText: string) => {
    await copyTextToClipboard(questionText);
    setCopiedQuestionId(id);
    setTimeout(() => {
      setCopiedQuestionId((prev) => (prev === id ? null : prev));
    }, 2000);
  };

  const handleDownloadMarkdown = () => {
    const md = formatBriefAsMarkdown(currentBrief);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = currentBrief.projectTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    a.download = `${slug || 'briefready-export'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddItemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    addItem({
      title: newTitle.trim(),
      status: newStatus,
      category: newCategory,
      quote: newQuote.trim() || undefined,
      reason: newReason.trim() || undefined,
      question: newQuestion.trim() || undefined,
    });
    setNewTitle('');
    setNewQuote('');
    setNewReason('');
    setNewQuestion('');
    setShowAddForm(false);
  };

  return (
    <div className="animate-stage-enter mx-auto max-w-6xl px-4 py-6 sm:px-6">
      {/* Structured Glassmorphic Summary Header */}
      <div
        className={`mb-6 rounded-3xl border p-5 backdrop-blur-2xl sm:p-6 ${
          isDark
            ? 'border-white/12 bg-[#0d1729]/75 shadow-[0_22px_58px_-14px_rgba(0,0,0,0.72)]'
            : 'border-white/80 bg-white/75 shadow-[0_20px_52px_-16px_rgba(15,23,42,0.11)]'
        }`}
      >
        {/* Top Meta Strip */}
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold ${
              isDark
                ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                : 'border-emerald-500/30 bg-emerald-500/10 text-[#147D5C]'
            }`}
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            <span>100% Quote-Verified</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium ${
              isDark
                ? 'border-white/10 bg-white/[0.05] text-slate-300'
                : 'border-slate-200/80 bg-white/70 text-slate-600'
            }`}
          >
            <Sparkles className="h-3 w-3 text-[#147D5C] dark:text-emerald-400" aria-hidden="true" />
            <span>
              {currentBrief.mode === 'hybrid-llm' ? 'Hybrid Groq + Rules' : 'Local Rule Engine'}
            </span>
          </span>

          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium ${
              isDark
                ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                : 'border-amber-500/25 bg-amber-500/10 text-amber-800'
            }`}
          >
            {currentBrief.stats.buzzwordsCaught} vague term(s) flagged
          </span>
        </div>

        {/* Title & Export Actions Row */}
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            <input
              value={currentBrief.projectTitle}
              onChange={(e) => updateProjectTitle(e.target.value)}
              aria-label="Project brief title"
              className={`w-full rounded-xl bg-transparent font-serif text-2xl font-bold tracking-tight outline-none transition focus:bg-white/40 focus:px-2 focus:ring-2 focus:ring-[#147D5C]/40 dark:focus:bg-white/5 sm:text-3xl ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            />
            <p
              className={`mt-1.5 max-w-2xl text-xs leading-relaxed sm:text-[13px] ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {currentBrief.clientSummary}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={handleCopyAllQuestions}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-4px_rgba(20,125,92,0.4)] transition-all duration-200 hover:scale-[1.02] hover:bg-emerald-500 hover:shadow-[0_0_20px_rgba(20,125,92,0.42)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {copyFeedback === 'copied' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied Questions</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  <span>Copy Questions ({includedQuestionsCount})</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium backdrop-blur-md transition-all duration-200 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                isDark
                  ? 'border-white/14 bg-white/[0.07] text-slate-200 hover:border-white/25 hover:bg-white/[0.12]'
                  : 'border-slate-200/85 bg-white/80 text-slate-700 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export .md</span>
            </button>

            {/* Distinct Coral PDF Button with Tooltip */}
            <div className="group relative">
              <button
                type="button"
                onClick={() => window.print()}
                aria-describedby="pdf-export-tooltip"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E2554C] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-4px_rgba(226,85,76,0.45)] transition-all duration-200 hover:scale-[1.02] hover:bg-[#ee635a] hover:shadow-[0_0_22px_rgba(226,85,76,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
              >
                <Printer className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                <span>PDF</span>
              </button>

              <div
                id="pdf-export-tooltip"
                role="tooltip"
                className={`pointer-events-none invisible absolute right-0 top-full z-30 mt-2 w-56 translate-y-1 rounded-xl border px-3 py-2 text-[11px] font-medium leading-snug opacity-0 backdrop-blur-xl transition-all duration-200 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 ${
                  isDark
                    ? 'border-white/15 bg-[#0b1526]/95 text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.65)]'
                    : 'border-slate-200/90 bg-white/95 text-slate-800 shadow-[0_12px_32px_rgba(15,23,42,0.16)]'
                }`}
              >
                Print your project brief or save it as a PDF.
              </div>
            </div>
          </div>
        </div>

        {/* Copy Empty Feedback */}
        {copyFeedback === 'empty' && (
          <div
            role="status"
            className="no-print mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200"
          >
            <AlertCircle className="h-3.5 w-3.5" />
            <span>No questions selected. Check at least one question in Client Questions to copy.</span>
          </div>
        )}

        {/* Classification Summary Counts */}
        <div
          className={`mt-4 flex flex-wrap items-center gap-2 border-t pt-3.5 text-xs ${
            isDark ? 'border-white/10' : 'border-slate-200/70'
          }`}
        >
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
              isDark
                ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300'
                : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-800'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{confirmed.length} Confirmed</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
              isDark
                ? 'border-amber-500/30 bg-amber-500/12 text-amber-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-800'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{unclear.length} Unclear</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
              isDark
                ? 'border-rose-500/30 bg-rose-500/12 text-rose-300'
                : 'border-rose-500/25 bg-rose-500/10 text-[#D13B47]'
            }`}
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{missing.length} Missing</span>
          </span>
        </div>

        {/* Warnings Notification */}
        {currentBrief.warnings.length > 0 && (
          <div
            className={`mt-3.5 rounded-2xl border px-4 py-2.5 text-xs backdrop-blur-md ${
              isDark
                ? 'border-amber-500/30 bg-amber-950/35 text-amber-200'
                : 'border-amber-300/70 bg-amber-50/80 text-amber-900'
            }`}
          >
            {currentBrief.warnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        )}
      </div>

      {/* Dual-View Glass Workspace */}
      <div className="no-print grid gap-6 lg:grid-cols-12">
        {/* LEFT: Original Client Request */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-24">
            <RawTextViewer key={currentBrief.id} />
          </div>
        </div>

        {/* RIGHT: Audit Brief / Deliverables / Client Questions */}
        <div className="lg:col-span-7">
          {/* Glass Tab Switcher */}
          <div
            role="tablist"
            aria-label="Brief workspace views"
            className={`no-print mb-5 flex flex-wrap items-center gap-1.5 rounded-2xl border p-1.5 backdrop-blur-xl ${
              isDark
                ? 'border-white/12 bg-[#0d1729]/70'
                : 'border-white/80 bg-white/70 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.08)]'
            }`}
          >
            {[
              { id: 'brief' as const, label: `Audit Brief (${currentBrief.items.length})` },
              { id: 'deliverables' as const, label: `Deliverables (${currentBrief.deliverables.length})` },
              { id: 'questions' as const, label: `Client Questions (${includedQuestionsCount})` },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] sm:flex-initial ${
                    active
                      ? isDark
                        ? 'bg-[#147D5C] text-white shadow-[0_4px_16px_rgba(20,125,92,0.38)]'
                        : 'bg-[#147D5C] text-white shadow-[0_4px_14px_rgba(20,125,92,0.3)]'
                      : isDark
                        ? 'text-slate-300 hover:bg-white/8 hover:text-white'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: Audit Brief with THREE Primary Glass Containers */}
          {activeTab === 'brief' && (
            <div className="animate-stage-enter space-y-5">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {activeHighlightId && (
                    <button
                      type="button"
                      onClick={() => setActiveHighlightId(null)}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        isDark
                          ? 'border-white/15 bg-white/8 text-slate-200 hover:bg-white/15'
                          : 'border-slate-200 bg-white/80 text-slate-600 hover:bg-white'
                      }`}
                    >
                      <X className="h-3 w-3" />
                      <span>Clear selection</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold backdrop-blur-md transition-all duration-200 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                    showAddForm
                      ? 'border-[#147D5C] bg-[#147D5C] text-white'
                      : isDark
                        ? 'border-white/14 bg-white/[0.07] text-slate-200 hover:border-emerald-400/50 hover:bg-emerald-500/12'
                        : 'border-slate-200/85 bg-white/80 text-slate-700 hover:border-emerald-500/45 hover:bg-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Item</span>
                </button>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleAddItemSubmit}
                  className={`animate-stage-enter no-print space-y-3 rounded-2xl border p-4 backdrop-blur-xl ${
                    isDark
                      ? 'border-emerald-500/30 bg-[#0d1729]/85 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.6)]'
                      : 'border-emerald-500/30 bg-white/85 shadow-[0_16px_40px_-12px_rgba(20,125,92,0.16)]'
                  }`}
                >
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#147D5C] dark:text-emerald-400">
                    Add Manual Requirement
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <input
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Requirement title..."
                      required
                      className={`sm:col-span-2 rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 ${
                        isDark
                          ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                          : 'border-slate-200 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
                      }`}
                    />
                    <select
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as RequirementStatus)}
                      aria-label="New requirement status"
                      className={`rounded-xl border px-2.5 py-2 text-xs outline-none ${
                        isDark
                          ? 'border-white/15 bg-slate-950/75 text-slate-100'
                          : 'border-slate-200 bg-white/90 text-slate-800'
                      }`}
                    >
                      <option value="confirmed">Confirmed</option>
                      <option value="unclear">Unclear</option>
                      <option value="missing">Missing (TBC)</option>
                    </select>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as RequirementCategory)}
                      aria-label="New requirement category"
                      className={`rounded-xl border px-2.5 py-2 text-xs outline-none ${
                        isDark
                          ? 'border-white/15 bg-slate-950/75 text-slate-100'
                          : 'border-slate-200 bg-white/90 text-slate-800'
                      }`}
                    >
                      {[
                        'Feature',
                        'Design',
                        'Timeline',
                        'Scope',
                        'Payments',
                        'Fulfillment',
                        'Content',
                        'Technical',
                        'General',
                      ].map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    {newStatus !== 'missing' && (
                      <input
                        value={newQuote}
                        onChange={(e) => setNewQuote(e.target.value)}
                        placeholder="Optional verbatim quote..."
                        className={`rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2 ${
                          isDark
                            ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                            : 'border-slate-200 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
                        }`}
                      />
                    )}
                  </div>

                  {newStatus !== 'confirmed' && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <input
                        value={newReason}
                        onChange={(e) => setNewReason(e.target.value)}
                        placeholder="Why is this unclear or missing?"
                        className={`rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2 ${
                          isDark
                            ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                            : 'border-slate-200 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
                        }`}
                      />
                      <input
                        value={newQuestion}
                        onChange={(e) => setNewQuestion(e.target.value)}
                        placeholder="Question to ask client..."
                        className={`rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2 ${
                          isDark
                            ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                            : 'border-slate-200 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
                        }`}
                      />
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="rounded-xl px-3 py-1.5 text-xs font-medium text-slate-500 hover:underline dark:text-slate-400"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-[#147D5C] px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-600"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}

              {/* Container 1: CONFIRMED REQUIREMENTS */}
              <section
                className={`rounded-3xl border p-4 backdrop-blur-xl transition-all duration-200 sm:p-5 ${
                  isDark
                    ? 'border-emerald-500/28 bg-emerald-500/[0.07] shadow-[0_14px_40px_-14px_rgba(16,185,129,0.2)] hover:border-emerald-400/45 hover:shadow-[0_16px_44px_-12px_rgba(16,185,129,0.28)]'
                    : 'border-emerald-500/25 bg-emerald-500/[0.06] shadow-[0_14px_38px_-14px_rgba(20,125,92,0.16)] hover:border-emerald-500/40 hover:shadow-[0_16px_42px_-12px_rgba(20,125,92,0.22)]'
                }`}
              >
                <div className="mb-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-xl border ${
                        isDark
                          ? 'border-emerald-400/35 bg-emerald-500/20 text-emerald-300'
                          : 'border-emerald-500/30 bg-emerald-500/15 text-[#147D5C]'
                      }`}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#147D5C] dark:text-emerald-300">
                      Confirmed Requirements
                    </h3>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      isDark
                        ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                        : 'border-emerald-500/25 bg-white/75 text-[#147D5C]'
                    }`}
                  >
                    {confirmed.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {confirmed.length === 0 ? (
                    <p
                      className={`rounded-2xl border border-dashed p-4 text-xs ${
                        isDark
                          ? 'border-emerald-500/25 text-slate-400'
                          : 'border-emerald-500/30 bg-white/40 text-slate-600'
                      }`}
                    >
                      No confirmed items found verbatim in the request yet.
                    </p>
                  ) : (
                    confirmed.map((item) => <RequirementCard key={item.id} item={item} />)
                  )}
                </div>
              </section>

              {/* Container 2: UNCLEAR REQUIREMENTS */}
              <section
                className={`rounded-3xl border p-4 backdrop-blur-xl transition-all duration-200 sm:p-5 ${
                  isDark
                    ? 'border-amber-500/28 bg-amber-500/[0.07] shadow-[0_14px_40px_-14px_rgba(245,158,11,0.18)] hover:border-amber-400/45 hover:shadow-[0_16px_44px_-12px_rgba(245,158,11,0.26)]'
                    : 'border-amber-500/28 bg-amber-500/[0.07] shadow-[0_14px_38px_-14px_rgba(227,158,43,0.16)] hover:border-amber-500/45 hover:shadow-[0_16px_42px_-12px_rgba(227,158,43,0.22)]'
                }`}
              >
                <div className="mb-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-xl border ${
                        isDark
                          ? 'border-amber-400/35 bg-amber-500/20 text-amber-300'
                          : 'border-amber-500/35 bg-amber-500/15 text-amber-700'
                      }`}
                    >
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800 dark:text-amber-300">
                      Unclear Requirements
                    </h3>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      isDark
                        ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                        : 'border-amber-500/30 bg-white/75 text-amber-800'
                    }`}
                  >
                    {unclear.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {unclear.length === 0 ? (
                    <p
                      className={`rounded-2xl border border-dashed p-4 text-xs ${
                        isDark
                          ? 'border-amber-500/25 text-slate-400'
                          : 'border-amber-500/30 bg-white/40 text-slate-600'
                      }`}
                    >
                      No subjective buzzwords flagged.
                    </p>
                  ) : (
                    unclear.map((item) => <RequirementCard key={item.id} item={item} />)
                  )}
                </div>
              </section>

              {/* Container 3: MISSING DECISIONS */}
              <section
                className={`rounded-3xl border p-4 backdrop-blur-xl transition-all duration-200 sm:p-5 ${
                  isDark
                    ? 'border-rose-500/28 bg-rose-500/[0.07] shadow-[0_14px_40px_-14px_rgba(244,63,94,0.2)] hover:border-rose-400/45 hover:shadow-[0_16px_44px_-12px_rgba(244,63,94,0.28)]'
                    : 'border-rose-500/25 bg-rose-500/[0.06] shadow-[0_14px_38px_-14px_rgba(209,59,71,0.16)] hover:border-rose-500/40 hover:shadow-[0_16px_42px_-12px_rgba(209,59,71,0.22)]'
                }`}
              >
                <div className="mb-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-xl border ${
                        isDark
                          ? 'border-rose-400/35 bg-rose-500/20 text-rose-300'
                          : 'border-rose-500/30 bg-rose-500/15 text-[#D13B47]'
                      }`}
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#D13B47] dark:text-rose-300">
                      Missing Decisions
                    </h3>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      isDark
                        ? 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                        : 'border-rose-500/25 bg-white/75 text-[#D13B47]'
                    }`}
                  >
                    {missing.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {missing.length === 0 ? (
                    <p
                      className={`rounded-2xl border border-dashed p-4 text-xs ${
                        isDark
                          ? 'border-rose-500/25 text-slate-400'
                          : 'border-rose-500/30 bg-white/40 text-slate-600'
                      }`}
                    >
                      No missing core decisions flagged.
                    </p>
                  ) : (
                    missing.map((item) => <RequirementCard key={item.id} item={item} />)
                  )}
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: Deliverables Checklist */}
          {activeTab === 'deliverables' && (
            <div
              className={`animate-stage-enter overflow-hidden rounded-3xl border backdrop-blur-2xl ${
                isDark
                  ? 'border-white/12 bg-[#0d1729]/72 shadow-[0_20px_56px_-14px_rgba(0,0,0,0.68)]'
                  : 'border-white/80 bg-white/74 shadow-[0_20px_52px_-16px_rgba(15,23,42,0.1)]'
              }`}
            >
              <div
                className={`border-b px-5 py-4 sm:px-6 ${
                  isDark ? 'border-white/10' : 'border-slate-200/70'
                }`}
              >
                <h3 className="font-serif text-xl font-bold tracking-tight">
                  Deliverables Checklist
                </h3>
                <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Verified scope only—derived strictly from Confirmed items.
                </p>
              </div>

              <div className="space-y-2.5 p-4 sm:p-5">
                {currentBrief.deliverables.length === 0 ? (
                  <div
                    className={`rounded-2xl border border-dashed p-8 text-center text-xs ${
                      isDark
                        ? 'border-white/12 text-slate-400'
                        : 'border-slate-200 text-slate-500'
                    }`}
                  >
                    No verified deliverables yet. Confirm items in the Audit Brief tab first.
                  </div>
                ) : (
                  currentBrief.deliverables.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDeliverable(d.id)}
                      className={`flex w-full items-start gap-3.5 rounded-2xl border p-3.5 text-left backdrop-blur-md transition-all duration-200 hover:scale-[1.01] hover:border-emerald-500/45 hover:shadow-[0_0_20px_rgba(20,125,92,0.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                        isDark
                          ? 'border-white/10 bg-slate-900/55 hover:bg-slate-900/80'
                          : 'border-slate-200/75 bg-white/75 hover:bg-white/95'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                          d.checked
                            ? 'border-[#147D5C] bg-[#147D5C] text-white shadow-[0_2px_8px_rgba(20,125,92,0.35)]'
                            : isDark
                              ? 'border-slate-600 bg-slate-950/60'
                              : 'border-slate-300 bg-white'
                        }`}
                      >
                        {d.checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm font-medium ${
                            !d.checked ? 'line-through opacity-45' : ''
                          }`}
                        >
                          {d.title}
                        </div>
                        {d.sourceQuote && (
                          <div
                            className={`mt-1 text-xs ${
                              isDark ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            Quote: <span className="italic">&ldquo;{d.sourceQuote}&rdquo;</span>
                          </div>
                        )}
                      </div>

                      <span
                        className={`shrink-0 rounded-lg border px-2.5 py-0.5 text-[11px] font-medium ${
                          isDark
                            ? 'border-white/10 bg-white/[0.06] text-slate-300'
                            : 'border-slate-200/80 bg-slate-100/80 text-slate-600'
                        }`}
                      >
                        {d.category}
                      </span>
                    </button>
                  ))
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newDelivText.trim()) return;
                  addDeliverable(newDelivText);
                  setNewDelivText('');
                }}
                className={`no-print flex flex-wrap gap-2.5 border-t px-4 py-4 backdrop-blur-md sm:flex-nowrap sm:px-5 ${
                  isDark
                    ? 'border-white/10 bg-slate-950/35'
                    : 'border-slate-200/70 bg-white/50'
                }`}
              >
                <input
                  value={newDelivText}
                  onChange={(e) => setNewDelivText(e.target.value)}
                  placeholder="Add an agreed deliverable..."
                  aria-label="New deliverable title"
                  className={`w-full flex-1 rounded-xl border px-3.5 py-2 text-xs outline-none backdrop-blur-md transition focus:ring-2 ${
                    isDark
                      ? 'border-white/12 bg-slate-900/70 text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:ring-emerald-500/20'
                      : 'border-slate-200/85 bg-white/80 text-slate-900 placeholder:text-slate-400 focus:border-[#147D5C] focus:bg-white focus:ring-[#147D5C]/20'
                  }`}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(20,125,92,0.32)] transition-all hover:scale-[1.02] hover:bg-emerald-500 hover:shadow-[0_0_18px_rgba(20,125,92,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: Client Questions */}
          {activeTab === 'questions' && (
            <div className="animate-stage-enter space-y-5">
              <div
                className={`overflow-hidden rounded-3xl border backdrop-blur-2xl ${
                  isDark
                    ? 'border-white/12 bg-[#0d1729]/72 shadow-[0_20px_56px_-14px_rgba(0,0,0,0.68)]'
                    : 'border-white/80 bg-white/74 shadow-[0_20px_52px_-16px_rgba(15,23,42,0.1)]'
                }`}
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-6 ${
                    isDark ? 'border-white/10' : 'border-slate-200/70'
                  }`}
                >
                  <div>
                    <h3 className="font-serif text-xl font-bold tracking-tight">
                      Client Questionnaire
                    </h3>
                    <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Select and customize questions before copying into your reply.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyAllQuestions}
                    className="no-print inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-4px_rgba(20,125,92,0.42)] transition-all duration-200 hover:scale-[1.02] hover:bg-emerald-500 hover:shadow-[0_0_20px_rgba(20,125,92,0.42)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    {copyFeedback === 'copied' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Copied Selected ({includedQuestionsCount})</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        <span>Copy All ({includedQuestionsCount})</span>
                      </>
                    )}
                  </button>
                </div>

                {copyFeedback === 'empty' && (
                  <div
                    role="status"
                    className="mx-5 mt-4 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3.5 py-2 text-xs font-medium text-amber-800 dark:text-amber-200"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>No questions are currently selected. Select at least one question to copy.</span>
                  </div>
                )}

                <div className="space-y-3 p-4 sm:p-5">
                  {currentBrief.questions.length === 0 ? (
                    <div
                      className={`rounded-2xl border border-dashed p-8 text-center text-xs ${
                        isDark
                          ? 'border-white/12 text-slate-400'
                          : 'border-slate-200 text-slate-500'
                      }`}
                    >
                      No open questions generated for this brief.
                    </div>
                  ) : (
                    currentBrief.questions.map((q) => {
                      const isCopied = copiedQuestionId === q.id;
                      return (
                        <div
                          key={q.id}
                          className={`rounded-2xl border p-4 backdrop-blur-md transition-all duration-200 ${
                            q.included
                              ? isDark
                                ? 'border-emerald-500/25 bg-slate-900/65 hover:border-emerald-400/45 hover:shadow-[0_0_20px_rgba(16,185,129,0.14)]'
                                : 'border-emerald-500/25 bg-white/85 hover:border-emerald-500/45 hover:shadow-[0_8px_22px_-6px_rgba(20,125,92,0.15)]'
                              : isDark
                                ? 'border-white/8 bg-slate-950/35 opacity-60 hover:opacity-85'
                                : 'border-slate-200/70 bg-white/45 opacity-60 hover:opacity-90'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => toggleQuestion(q.id)}
                              aria-label="Toggle question in reply"
                              aria-pressed={q.included}
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                                q.included
                                  ? 'border-[#147D5C] bg-[#147D5C] text-white shadow-[0_2px_8px_rgba(20,125,92,0.35)]'
                                  : isDark
                                    ? 'border-slate-600 bg-slate-900/70'
                                    : 'border-slate-300 bg-white'
                              }`}
                            >
                              {q.included && <Check className="h-3 w-3 stroke-[2.5]" />}
                            </button>

                            <div className="min-w-0 flex-1">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 font-semibold uppercase tracking-wide ${
                                      q.priority === 'high'
                                        ? isDark
                                          ? 'border-rose-400/35 bg-rose-500/15 text-rose-300'
                                          : 'border-rose-500/30 bg-rose-500/10 text-[#D13B47]'
                                        : q.priority === 'medium'
                                          ? isDark
                                            ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
                                            : 'border-amber-500/35 bg-amber-500/12 text-amber-800'
                                          : isDark
                                            ? 'border-white/12 bg-white/5 text-slate-400'
                                            : 'border-slate-200 bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {q.priority} priority
                                  </span>

                                  <span
                                    className={`rounded-full border px-2 py-0.5 font-medium ${
                                      isDark
                                        ? 'border-white/10 bg-white/[0.05] text-slate-300'
                                        : 'border-slate-200/80 bg-slate-100/75 text-slate-600'
                                    }`}
                                  >
                                    {q.sourceType === 'unclear' ? 'Unclear term' : 'Missing decision'}
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleCopySingleQuestion(q.id, q.question)}
                                  className={`no-print inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                                    isCopied
                                      ? 'border-[#147D5C] bg-[#147D5C] text-white'
                                      : isDark
                                        ? 'border-white/12 bg-white/[0.06] text-slate-200 hover:border-emerald-400/45 hover:bg-emerald-500/15'
                                        : 'border-slate-200/80 bg-white/80 text-slate-700 hover:border-emerald-500/45 hover:bg-emerald-50'
                                  }`}
                                  title="Copy this question"
                                  aria-label={`Copy question: ${q.question}`}
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="h-3 w-3" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              <textarea
                                value={q.question}
                                onChange={(e) => updateQuestionText(q.id, e.target.value)}
                                rows={2}
                                aria-label="Question text"
                                className={`w-full resize-none rounded-xl border border-transparent bg-transparent px-2 py-1.5 text-sm leading-relaxed outline-none transition focus:border-emerald-500/40 focus:bg-white/60 dark:focus:bg-slate-950/60`}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div
                className={`rounded-3xl border p-5 backdrop-blur-2xl ${
                  isDark
                    ? 'border-white/12 bg-[#0d1729]/72 shadow-[0_20px_56px_-14px_rgba(0,0,0,0.68)]'
                    : 'border-white/80 bg-white/74 shadow-[0_20px_52px_-16px_rgba(15,23,42,0.1)]'
                }`}
              >
                <div
                  className={`mb-2.5 text-xs font-bold uppercase tracking-[0.14em] ${
                    isDark ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  Ready-to-Send Reply Preview
                </div>
                <pre
                  className={`whitespace-pre-wrap rounded-2xl border p-4 font-sans text-xs leading-relaxed ${
                    isDark
                      ? 'border-white/8 bg-slate-950/60 text-slate-200'
                      : 'border-slate-200/75 bg-white/65 text-slate-700'
                  }`}
                >
                  {formatClientQuestionnaire(currentBrief)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Complete Print / PDF View (all sections regardless of active tab) */}
      <div className="hidden print:block space-y-6 text-slate-900">
        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#147D5C]">
            1. Confirmed Scope ({confirmed.length})
          </h2>
          {confirmed.length === 0 ? (
            <p className="text-xs text-slate-600">No confirmed items.</p>
          ) : (
            <ul className="list-disc space-y-1.5 pl-5 text-xs">
              {confirmed.map((item) => (
                <li key={item.id}>
                  <strong>[{item.category}]</strong> {item.title}
                  {item.quote && <span className="italic text-slate-600"> — &ldquo;{item.quote}&rdquo;</span>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#c98416]">
            2. Unclear / Subjective Terms ({unclear.length})
          </h2>
          {unclear.length === 0 ? (
            <p className="text-xs text-slate-600">No unclear terms flagged.</p>
          ) : (
            <ul className="list-disc space-y-1.5 pl-5 text-xs">
              {unclear.map((item) => (
                <li key={item.id}>
                  <strong>[{item.category}]</strong> {item.quote ? `"${item.quote}": ` : ''}
                  {item.reason ?? item.title}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#D13B47]">
            3. Missing Decisions — TBC ({missing.length})
          </h2>
          {missing.length === 0 ? (
            <p className="text-xs text-slate-600">No missing decisions flagged.</p>
          ) : (
            <ul className="list-disc space-y-1.5 pl-5 text-xs">
              {missing.map((item) => (
                <li key={item.id}>
                  <strong>[{item.category}]</strong> {item.title}
                  {item.reason ? ` — ${item.reason}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-800">
            4. Deliverables Checklist ({currentBrief.deliverables.length})
          </h2>
          {currentBrief.deliverables.length === 0 ? (
            <p className="text-xs text-slate-600">No verified deliverables.</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {currentBrief.deliverables.map((d) => (
                <li key={d.id}>
                  [{d.checked ? 'x' : ' '}] <strong>[{d.category}]</strong> {d.title}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-800">
            5. Client Clarification Questionnaire
          </h2>
          <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 p-3 font-sans text-xs leading-relaxed">
            {formatClientQuestionnaire(currentBrief)}
          </pre>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-600">
            Original Client Request
          </h2>
          <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 p-3 font-sans text-xs leading-relaxed">
            {currentBrief.rawText}
          </pre>
        </section>
      </div>
    </div>
  );
}
