'use client';

import { useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  Plus,
  Printer,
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

  const [copiedType, setCopiedType] = useState<'questions' | null>(null);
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
    setCopiedType('questions');
    setTimeout(() => setCopiedType(null), 2000);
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

  const includedQuestionsCount = currentBrief.questions.filter((q) => q.included).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      {/* Top Audit Header */}
      <div
        className={`mb-5 rounded-2xl border p-5 ${
          isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-[#147D5C] dark:text-emerald-400">
                100% Quote-Verified
              </span>
              <span>·</span>
              <span>
                {currentBrief.mode === 'hybrid-llm'
                  ? 'Hybrid GPT-4o-mini + Rules'
                  : 'Local Rule Engine'}
              </span>
              <span>·</span>
              <span>{currentBrief.stats.buzzwordsCaught} vague term(s) flagged</span>
            </div>

            <input
              value={currentBrief.projectTitle}
              onChange={(e) => updateProjectTitle(e.target.value)}
              aria-label="Project brief title"
              className={`w-full bg-transparent font-serif text-2xl font-bold tracking-tight outline-none focus:underline ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            />
            <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              {currentBrief.clientSummary}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyQuestions}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
            >
              {copiedType === 'questions' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied Questions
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
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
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
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              PDF
            </button>
          </div>
        </div>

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

      {/* Dual-View Layout (hidden in print; replaced by full-report print view below) */}
      <div className="no-print grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-20">
            <RawTextViewer key={currentBrief.id} />
          </div>
        </div>

        <div className="lg:col-span-7">
          {/* Clean Underline Tabs */}
          <div
            className={`no-print mb-5 flex items-center gap-6 border-b ${
              isDark ? 'border-slate-800' : 'border-slate-200'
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
                  onClick={() => setActiveTab(tab.id)}
                  className={`border-b-2 pb-2.5 text-xs font-semibold transition ${
                    active
                      ? 'border-[#147D5C] text-[#147D5C] dark:text-emerald-400'
                      : isDark
                        ? 'border-transparent text-slate-400 hover:text-slate-200'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: Audit Brief */}
          {activeTab === 'brief' && (
            <div className="space-y-6">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-[#147D5C] px-2.5 py-0.5 font-medium text-white">
                    {confirmed.length} Confirmed
                  </span>
                  <span className="rounded-full bg-[#E39E2B] px-2.5 py-0.5 font-medium text-white">
                    {unclear.length} Unclear
                  </span>
                  <span className="rounded-full bg-[#D13B47] px-2.5 py-0.5 font-medium text-white">
                    {missing.length} Missing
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
                    isDark ? 'border-slate-700 bg-slate-900' : 'border-emerald-200 bg-white'
                  }`}
                >
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Add Manual Requirement
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <input
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Requirement title..."
                      required
                      className={`sm:col-span-2 rounded-lg border px-3 py-1.5 text-sm outline-none ${
                        isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
                      }`}
                    />
                    <select
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as RequirementStatus)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                        isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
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
                        isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      {['Feature', 'Design', 'Timeline', 'Scope', 'Payments', 'Fulfillment', 'Content', 'Technical', 'General'].map(
                        (cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        )
                      )}
                    </select>

                    {newStatus !== 'missing' && (
                      <input
                        value={newQuote}
                        onChange={(e) => setNewQuote(e.target.value)}
                        placeholder="Optional verbatim quote..."
                        className={`rounded-lg border px-3 py-1.5 text-xs outline-none ${
                          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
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
                          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
                        }`}
                      />
                      <input
                        value={newQuestion}
                        onChange={(e) => setNewQuestion(e.target.value)}
                        placeholder="Question to ask client..."
                        className={`rounded-lg border px-3 py-1.5 text-xs outline-none ${
                          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'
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
                      Add
                    </button>
                  </div>
                </form>
              )}

              <section>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#147D5C] dark:text-emerald-400">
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

              <section>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#c98416] dark:text-[#E39E2B]">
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

              <section>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#D13B47]">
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

          {/* TAB 2: Clean Statement-of-Work Deliverables Checklist */}
          {activeTab === 'deliverables' && (
            <div
              className={`overflow-hidden rounded-2xl border ${
                isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
              }`}
            >
              <div
                className={`border-b px-5 py-4 ${
                  isDark ? 'border-slate-800' : 'border-slate-100'
                }`}
              >
                <h3 className="font-serif text-lg font-bold">Deliverables Checklist</h3>
                <p className={`mt-0.5 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Verified scope only—derived strictly from Confirmed items.
                </p>
              </div>

              <div className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                {currentBrief.deliverables.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No verified deliverables yet. Confirm items in the Audit Brief tab first.
                  </div>
                ) : (
                  currentBrief.deliverables.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDeliverable(d.id)}
                      className={`flex w-full items-start gap-3.5 px-5 py-3.5 text-left transition ${
                        isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition ${
                          d.checked
                            ? 'border-[#147D5C] bg-[#147D5C] text-white'
                            : isDark
                              ? 'border-slate-600 bg-transparent'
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
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Quote: <span className="italic">&ldquo;{d.sourceQuote}&rdquo;</span>
                          </div>
                        )}
                      </div>

                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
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
                className={`no-print flex gap-2 border-t px-5 py-3.5 ${
                  isDark ? 'border-slate-800 bg-slate-950/30' : 'border-slate-100 bg-slate-50/50'
                }`}
              >
                <input
                  value={newDelivText}
                  onChange={(e) => setNewDelivText(e.target.value)}
                  placeholder="Add an agreed deliverable..."
                  className={`flex-1 rounded-lg border px-3 py-1.5 text-xs outline-none ${
                    isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
                  }`}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#147D5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: Clean Client Questionnaire */}
          {activeTab === 'questions' && (
            <div className="space-y-4">
              <div
                className={`overflow-hidden rounded-2xl border ${
                  isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
                }`}
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4 ${
                    isDark ? 'border-slate-800' : 'border-slate-100'
                  }`}
                >
                  <div>
                    <h3 className="font-serif text-lg font-bold">Client Questionnaire</h3>
                    <p className={`mt-0.5 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Select and customize questions before copying into your reply.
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
                        Copied Reply
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        Copy Reply
                      </>
                    )}
                  </button>
                </div>

                <div className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                  {currentBrief.questions.map((q) => (
                    <div
                      key={q.id}
                      className={`flex items-start gap-3.5 px-5 py-3.5 transition ${
                        !q.included ? 'opacity-45' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleQuestion(q.id)}
                        aria-label="Toggle question in reply"
                        className={`mt-1 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition ${
                          q.included
                            ? 'border-[#147D5C] bg-[#147D5C] text-white'
                            : isDark
                              ? 'border-slate-600 bg-transparent'
                              : 'border-slate-300 bg-white'
                        }`}
                      >
                        {q.included && <Check className="h-3 w-3 stroke-[2.5]" />}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex items-center gap-2 text-[11px]">
                          <span
                            className={`font-semibold uppercase ${
                              q.priority === 'high'
                                ? 'text-[#D13B47]'
                                : q.priority === 'medium'
                                  ? 'text-[#c98416] dark:text-[#E39E2B]'
                                  : 'text-slate-400'
                            }`}
                          >
                            {q.priority}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {q.sourceType === 'unclear' ? 'Unclear term' : 'Missing decision'}
                          </span>
                        </div>

                        <textarea
                          value={q.question}
                          onChange={(e) => updateQuestionText(q.id, e.target.value)}
                          rows={2}
                          className={`w-full resize-none rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-sm leading-relaxed outline-none transition focus:border-slate-300 focus:bg-slate-50 dark:focus:border-slate-700 dark:focus:bg-slate-950`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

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
