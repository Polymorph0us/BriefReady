'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  HelpCircle,
  ListChecks,
  MessageSquareText,
  Plus,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { formatBriefAsMarkdown, formatClientQuestionnaire } from '@/lib/brief/exportBrief';
import { RequirementCategory, RequirementStatus } from '@/lib/brief/schema';
import { useBriefStore } from '@/store/useBriefStore';
import { RawTextViewer } from './RawTextViewer';
import { RequirementCard } from './RequirementCard';

export function DualViewWorkspace() {
  const {
    currentBrief,
    activeTab,
    setActiveTab,
    updateProjectTitle,
    addItem,
    toggleDeliverable,
    addDeliverable,
    toggleQuestion,
    updateQuestionText,
    theme,
  } = useBriefStore();

  const [copiedType, setCopiedType] = useState<'questions' | 'markdown' | null>(null);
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

  const handleCopyQuestions = async () => {
    const text = formatClientQuestionnaire(currentBrief);
    await navigator.clipboard.writeText(text);
    setCopiedType('questions');
    setTimeout(() => setCopiedType(null), 2000);
  };

  const handleDownloadMarkdown = () => {
    const md = formatBriefAsMarkdown(currentBrief);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentBrief.projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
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

  const includedQuestionsCount = currentBrief.questions.filter((q) => q.included).length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Top Audit Summary & Export Bar */}
      <div
        className={`mb-5 rounded-2xl border p-4 shadow-xs sm:p-5 ${
          isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  isDark ? 'bg-emerald-950 text-emerald-300' : 'bg-emerald-50 text-[#147D5C]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                100% Quote-Verified
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {currentBrief.mode === 'hybrid-llm'
                  ? 'Hybrid GPT-4o-mini + Rules'
                  : 'Local Rule Engine'}
              </span>
              <span className="text-[11px] text-slate-400">
                {currentBrief.stats.buzzwordsCaught} vague term(s) flagged
              </span>
            </div>

            <input
              value={currentBrief.projectTitle}
              onChange={(e) => updateProjectTitle(e.target.value)}
              aria-label="Project brief title"
              className={`w-full bg-transparent font-serif text-xl font-bold tracking-tight outline-none focus:underline sm:text-2xl ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            />
            <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              {currentBrief.clientSummary}
            </p>
          </div>

          {/* Export Action Buttons */}
          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyQuestions}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
            >
              {copiedType === 'questions' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied Questions!
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  Copy Questions ({includedQuestionsCount})
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                isDark
                  ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
          </div>
        </div>

        {/* Warnings notice (e.g. local fallback or demoted quotes) */}
        {currentBrief.warnings.length > 0 && (
          <div
            className={`mt-3 rounded-xl border px-3.5 py-2 text-xs ${
              isDark
                ? 'border-amber-900/60 bg-amber-950/30 text-amber-200'
                : 'border-amber-200 bg-amber-50/70 text-amber-900'
            }`}
          >
            {currentBrief.warnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        )}
      </div>

      {/* Dual-View Grid */}
      <div className="print-full grid gap-5 lg:grid-cols-12">
        {/* Left Pane: Raw Request with linked highlights */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-20">
            <RawTextViewer />
          </div>
        </div>

        {/* Right Pane: Structured Brief, Deliverables, Questionnaire */}
        <div className="lg:col-span-7">
          {/* Tab Switcher */}
          <div
            className={`no-print mb-4 flex flex-wrap gap-1.5 rounded-xl border p-1.5 ${
              isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab('brief')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                activeTab === 'brief'
                  ? 'bg-[#102B23] text-white'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Audit Brief ({currentBrief.items.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('deliverables')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                activeTab === 'deliverables'
                  ? 'bg-[#102B23] text-white'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              Deliverables ({currentBrief.deliverables.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('questions')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                activeTab === 'questions'
                  ? 'bg-[#102B23] text-white'
                  : isDark
                    ? 'text-slate-300 hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Client Questions ({includedQuestionsCount})
            </button>
          </div>

          {/* TAB 1: Audit Brief (Confirmed / Unclear / Missing) */}
          {activeTab === 'brief' && (
            <div className="space-y-6">
              <div className="no-print flex items-center justify-between">
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-[#147D5C]/15 px-2.5 py-1 font-semibold text-[#147D5C]">
                    {confirmed.length} Confirmed
                  </span>
                  <span className="rounded-full bg-[#E39E2B]/15 px-2.5 py-1 font-semibold text-[#b87a14] dark:text-[#E39E2B]">
                    {unclear.length} Unclear
                  </span>
                  <span className="rounded-full bg-[#D13B47]/15 px-2.5 py-1 font-semibold text-[#D13B47]">
                    {missing.length} Missing (TBC)
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    isDark
                      ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Item
                </button>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleAddItemSubmit}
                  className={`no-print space-y-3 rounded-xl border p-4 ${
                    isDark ? 'border-slate-700 bg-slate-900' : 'border-emerald-200 bg-emerald-50/40'
                  }`}
                >
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Add Manual Requirement / Note
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <input
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Requirement title..."
                      required
                      className={`sm:col-span-2 rounded-lg border px-3 py-1.5 text-sm outline-none ${
                        isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
                      }`}
                    />
                    <select
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as RequirementStatus)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                        isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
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
                      className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                        isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
                      }`}
                    >
                      {['Feature', 'Design', 'Timeline', 'Scope', 'Payments', 'Fulfillment', 'Content', 'Technical', 'General'].map(
                        (cat) => (
                          <option key={cat} value={cat}>
                            Category: {cat}
                          </option>
                        )
                      )}
                    </select>

                    {newStatus !== 'missing' && (
                      <input
                        value={newQuote}
                        onChange={(e) => setNewQuote(e.target.value)}
                        placeholder="Optional verbatim quote from request..."
                        className={`rounded-lg border px-3 py-1.5 text-xs outline-none ${
                          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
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
                        className={`rounded-lg border px-3 py-1.5 text-xs outline-none ${
                          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
                        }`}
                      />
                      <input
                        value={newQuestion}
                        onChange={(e) => setNewQuestion(e.target.value)}
                        placeholder="Question to ask client..."
                        className={`rounded-lg border px-3 py-1.5 text-xs outline-none ${
                          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
                        }`}
                      />
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="rounded-lg px-3 py-1.5 text-xs text-slate-500 hover:underline"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#147D5C] px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      Add to Brief
                    </button>
                  </div>
                </form>
              )}

              {/* Bucket 1: Confirmed */}
              <section>
                <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold">
                  <CheckCircle2 className="h-4 w-4 text-[#147D5C]" />
                  Confirmed Scope ({confirmed.length})
                </h3>
                <div className="space-y-2.5">
                  {confirmed.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-4 text-xs text-slate-500 dark:border-slate-800">
                      No confirmed items found verbatim in the request yet.
                    </p>
                  ) : (
                    confirmed.map((item) => <RequirementCard key={item.id} item={item} />)
                  )}
                </div>
              </section>

              {/* Bucket 2: Unclear */}
              <section>
                <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold">
                  <AlertTriangle className="h-4 w-4 text-[#E39E2B]" />
                  Unclear / Subjective Terms ({unclear.length})
                </h3>
                <div className="space-y-2.5">
                  {unclear.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-4 text-xs text-slate-500 dark:border-slate-800">
                      No subjective buzzwords flagged.
                    </p>
                  ) : (
                    unclear.map((item) => <RequirementCard key={item.id} item={item} />)
                  )}
                </div>
              </section>

              {/* Bucket 3: Missing (TBC) */}
              <section>
                <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold">
                  <HelpCircle className="h-4 w-4 text-[#D13B47]" />
                  Missing Decisions — TBC ({missing.length})
                </h3>
                <div className="space-y-2.5">
                  {missing.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-4 text-xs text-slate-500 dark:border-slate-800">
                      No missing core decisions flagged.
                    </p>
                  ) : (
                    missing.map((item) => <RequirementCard key={item.id} item={item} />)
                  )}
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: Deliverables Checklist (Confirmed Scope Only) */}
          {activeTab === 'deliverables' && (
            <div
              className={`rounded-2xl border p-5 ${
                isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold">Statement of Work Deliverables</h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Strictly derived from <strong>Confirmed</strong> requirements only—zero guessed
                    features.
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {currentBrief.deliverables.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                    No verified deliverables yet. Confirm items in the Audit Brief tab first.
                  </div>
                ) : (
                  currentBrief.deliverables.map((d) => (
                    <label
                      key={d.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                        isDark
                          ? 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                          : 'border-slate-200 bg-slate-50/50 hover:border-emerald-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={d.checked}
                        onChange={() => toggleDeliverable(d.id)}
                        className="mt-0.5 h-4 w-4 rounded accent-[#147D5C]"
                      />
                      <div className="flex-1">
                        <div
                          className={`text-sm font-medium ${
                            !d.checked ? 'line-through opacity-50' : ''
                          }`}
                        >
                          {d.title}
                        </div>
                        {d.sourceQuote && (
                          <div className="mt-1 text-xs italic text-emerald-700 dark:text-emerald-400">
                            Source: &ldquo;{d.sourceQuote}&rdquo;
                          </div>
                        )}
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          isDark ? 'bg-slate-800 text-slate-300' : 'bg-white text-slate-600'
                        }`}
                      >
                        {d.category}
                      </span>
                    </label>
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
                className="no-print mt-4 flex gap-2"
              >
                <input
                  value={newDelivText}
                  onChange={(e) => setNewDelivText(e.target.value)}
                  placeholder="Add an agreed deliverable..."
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${
                    isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
                  }`}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#147D5C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: Client Questionnaire */}
          {activeTab === 'questions' && (
            <div className="space-y-4">
              <div
                className={`rounded-2xl border p-5 ${
                  isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold">Prioritized Client Questionnaire</h3>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Toggle or edit questions before copying into your client reply.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyQuestions}
                    className="no-print inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    {copiedType === 'questions' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copied Reply!
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        Copy Ready-to-Send Reply
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {currentBrief.questions.map((q) => (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-3.5 transition ${
                        !q.included ? 'opacity-50' : ''
                      } ${isDark ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50/50'}`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                          <input
                            type="checkbox"
                            checked={q.included}
                            onChange={() => toggleQuestion(q.id)}
                            className="h-4 w-4 rounded accent-[#147D5C]"
                          />
                          <span>Include in reply</span>
                        </label>

                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold uppercase ${
                              q.priority === 'high'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                : q.priority === 'medium'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {q.priority}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-medium ${
                              q.sourceType === 'unclear'
                                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {q.sourceType === 'unclear' ? 'From Unclear' : 'From Missing'}
                          </span>
                        </div>
                      </div>

                      <textarea
                        value={q.question}
                        onChange={(e) => updateQuestionText(q.id, e.target.value)}
                        rows={2}
                        className={`w-full resize-none rounded-lg border p-2 text-xs leading-relaxed outline-none focus:ring-1 ${
                          isDark
                            ? 'border-slate-800 bg-slate-900 text-slate-100 focus:border-emerald-500'
                            : 'border-slate-200 bg-white text-slate-800 focus:border-[#147D5C]'
                        }`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Ready-to-Send Email Preview */}
              <div
                className={`rounded-2xl border p-5 ${
                  isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Ready-to-Send Reply Preview
                </div>
                <pre
                  className={`whitespace-pre-wrap rounded-xl p-4 font-sans text-xs leading-relaxed ${
                    isDark ? 'bg-slate-950 text-slate-200' : 'bg-slate-50 text-slate-700'
                  }`}
                >
                  {formatClientQuestionnaire(currentBrief)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
