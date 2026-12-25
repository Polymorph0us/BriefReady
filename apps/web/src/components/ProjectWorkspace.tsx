'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  Download,
  MessageSquarePlus,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ClaimView,
  ConflictRecord,
  ProjectDto,
  ProjectQuestion,
  ReplyChangeProposal,
  SpeakerRole,
  ThreadMessage,
} from '@briefready/contracts';
import { Phase5Panel } from '@/components/Phase5Panel';
import { DocumentsPanel } from '@/components/DocumentsPanel';
import { AnalyticsPanel } from '@/components/AnalyticsPanel';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface WorkspaceResponse {
  project: ProjectDto;
  claims: ClaimView[];
  conflicts: ConflictRecord[];
  questions: ProjectQuestion[];
  messages: ThreadMessage[];
  proposals: ReplyChangeProposal[];
}

export function ProjectWorkspace({
  projectId,
  csrfToken,
  isDark,
}: {
  projectId: string;
  csrfToken: string;
  isDark: boolean;
}) {
  const queryClient = useQueryClient();
  const [activeSubTab, setActiveSubTab] = useState<
    'claims' | 'thread' | 'conflicts' | 'questions' | 'replies'
  >('claims');

  const draftKey = `briefready_thread_draft_${projectId}`;
  const replyDraftKey = `briefready_reply_draft_${projectId}`;

  const [threadText, setThreadText] = useState(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem(draftKey) || '' : ''
  );
  const [replyText, setReplyText] = useState(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem(replyDraftKey) || '' : ''
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') window.localStorage.setItem(draftKey, threadText);
  }, [draftKey, threadText]);

  useEffect(() => {
    if (typeof window !== 'undefined') window.localStorage.setItem(replyDraftKey, replyText);
  }, [replyDraftKey, replyText]);

  const wsQuery = useQuery<WorkspaceResponse>({
    queryKey: ['workspace', projectId],
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/workspace`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load project workspace.');
      return res.json();
    },
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workspace', projectId] });

  const ingestThread = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/threads`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ rawThread: threadText }),
      });
      if (!res.ok) throw new Error('Failed to parse thread.');
      return res.json();
    },
    onSuccess: () => {
      setThreadText('');
      setFeedback('Thread parsed into messages and provisional claims.');
      void refresh();
    },
    onError: (e: Error) => setFeedback(e.message),
  });

  const updateSpeaker = useMutation({
    mutationFn: async (p: { msgId: string; speakerRole: SpeakerRole }) => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/thread-messages/${p.msgId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ speakerRole: p.speakerRole }),
      });
      if (!res.ok) throw new Error('Failed to update speaker role.');
      return res.json();
    },
    onSuccess: () => void refresh(),
  });

  const resolveConflict = useMutation({
    mutationFn: async (p: { conflictId: string; status: 'RESOLVED' | 'DISMISSED'; note: string }) => {
      const res = await fetch(
        `${API_BASE}/v1/projects/${projectId}/conflicts/${p.conflictId}/resolve`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
          body: JSON.stringify({ status: p.status, resolutionNote: p.note || 'Resolved by user' }),
        }
      );
      if (!res.ok) throw new Error('Failed to resolve conflict.');
      return res.json();
    },
    onSuccess: () => {
      setFeedback('Conflict decision recorded.');
      void refresh();
    },
  });

  const planQuestions = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/questions/plan`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrfToken },
      });
      if (!res.ok) throw new Error('Failed to plan questions.');
      return res.json();
    },
    onSuccess: () => {
      setFeedback('Clarification batch prioritized (max 7).');
      void refresh();
    },
  });

  const submitAnswer = useMutation({
    mutationFn: async (p: { qId: string; answerText: string; selectedOptionId?: string }) => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/questions/${p.qId}/answers`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({
          selectedOptionId: p.selectedOptionId,
          answerText: p.answerText,
          provenance: 'client_reply',
        }),
      });
      if (!res.ok) throw new Error('Failed to submit answer.');
      return res.json();
    },
    onSuccess: () => {
      setFeedback('Answer recorded and linked to claim.');
      void refresh();
    },
  });

  const submitReply = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/replies`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ replyText }),
      });
      if (!res.ok) throw new Error('Failed to process client reply.');
      return res.json();
    },
    onSuccess: () => {
      setReplyText('');
      setFeedback('Client reply parsed into proposals awaiting review.');
      void refresh();
    },
    onError: (e: Error) => setFeedback(e.message),
  });

  const decideProposal = useMutation({
    mutationFn: async (p: { proposalId: string; decision: 'ACCEPTED' | 'REJECTED' | 'NEEDS_CLARIFICATION' }) => {
      const res = await fetch(
        `${API_BASE}/v1/projects/${projectId}/proposals/${p.proposalId}/decide`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
          body: JSON.stringify({ decision: p.decision }),
        }
      );
      if (!res.ok) throw new Error('Failed to apply proposal decision.');
      return res.json();
    },
    onSuccess: () => {
      setFeedback('Proposal decision applied to ledger.');
      void refresh();
    },
  });

  const data = wsQuery.data;
  const openConflicts = data?.conflicts.filter((c) => c.status === 'OPEN') ?? [];
  const pendingProposals = data?.proposals.filter((p) => p.status === 'PENDING_REVIEW') ?? [];
  const openQuestions = data?.questions.filter((q) => q.status === 'OPEN' || q.status === 'SENT') ?? [];

  const copyQuestions = () => {
    const text = openQuestions
      .map((q, i) => `${i + 1}. [${q.priority.toUpperCase()}] ${q.questionText}`)
      .join('\n');
    if (navigator.clipboard && text) {
      void navigator.clipboard.writeText(text);
      setFeedback(`Copied ${openQuestions.length} question(s) to clipboard.`);
    }
  };

  return (
    <section
      aria-label="Project Clarification Workspace"
      className={`mt-4 rounded-2xl border p-4 text-xs ${
        isDark ? 'border-white/12 bg-slate-900/70 text-slate-100' : 'border-slate-200 bg-white text-slate-900'
      }`}
    >
      {!isOnline && (
        <div
          role="status"
          className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-amber-700 dark:text-amber-200"
        >
          <WifiOff className="h-4 w-4" />
          <span>Offline: drafts are preserved locally and will sync when connectivity returns.</span>
        </div>
      )}

      {wsQuery.isError && (
        <div role="alert" className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-600">
          Could not refresh workspace. Showing last cached data if available.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/20 pb-3">
        <div>
          <h3 className="font-serif text-base font-bold">
            {data?.project.name ?? 'Project Workspace'} (v{data?.project.version ?? 1})
          </h3>
          {wsQuery.isFetching && (
            <span className="inline-flex items-center gap-1 opacity-70">
              <RefreshCw className="h-3 w-3 animate-spin" /> Syncing…
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['md', 'json', 'html', 'docx'] as const).map((fmt) => (
            <a
              key={fmt}
              href={`${API_BASE}/v1/projects/${projectId}/export?format=${fmt}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300/35 px-2 py-1 font-medium hover:bg-emerald-500/10"
            >
              <Download className="h-3 w-3" /> {fmt.toUpperCase()}
            </a>
          ))}
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div role="tablist" aria-label="Workspace sections" className="mt-3 flex flex-wrap gap-1.5">
        {(
          [
            ['claims', `Claims (${data?.claims.length ?? 0})`],
            ['thread', `Thread (${data?.messages.length ?? 0})`],
            ['conflicts', `Conflicts (${openConflicts.length})`],
            ['questions', `Questions (${openQuestions.length})`],
            ['replies', `Proposals (${pendingProposals.length})`],
          ] as const
        ).map(([tabId, label]) => (
          <button
            key={tabId}
            role="tab"
            type="button"
            aria-selected={activeSubTab === tabId}
            onClick={() => setActiveSubTab(tabId)}
            className={`rounded-lg px-2.5 py-1.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
              activeSubTab === tabId
                ? 'bg-[#147D5C] text-white'
                : 'border border-slate-300/30 hover:bg-emerald-500/10'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div role="status" className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
          {feedback}
        </div>
      )}

      {/* Claims View */}
      {activeSubTab === 'claims' && (
        <div className="mt-3 space-y-2">
          {(data?.claims ?? []).map((claim) => (
            <div key={claim.id} className="rounded-xl border border-slate-300/30 p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{claim.title}</span>
                <span className="rounded-full border border-slate-300/40 px-2 py-0.5 text-[10px] font-bold">
                  {claim.state}
                </span>
              </div>
              {claim.supportingEvidence[0] && (
                <p className="italic opacity-80">&ldquo;{claim.supportingEvidence[0].quote}&rdquo;</p>
              )}
              <div className="text-[11px] opacity-70">
                Why: {claim.verificationResult.supportChecksPassed ? 'Verbatim & support checks passed' : 'Needs verification/clarification'} · Provenance: {claim.provenance}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Thread Input & Speaker Role View */}
      {activeSubTab === 'thread' && (
        <div className="mt-3 space-y-3">
          <label className="block font-semibold" htmlFor={`thread-input-${projectId}`}>
            Paste conversation thread
          </label>
          <textarea
            id={`thread-input-${projectId}`}
            rows={4}
            value={threadText}
            onChange={(e) => setThreadText(e.target.value)}
            placeholder="[10:15 AM] Sarah (Client): We need an online store with Stripe..."
            className="w-full rounded-xl border border-slate-300/40 bg-transparent p-2.5 text-xs"
          />
          <button
            type="button"
            onClick={() => ingestThread.mutate()}
            disabled={!isOnline || threadText.trim().length < 10 || ingestThread.isPending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#147D5C] px-3 py-1.5 font-semibold text-white disabled:opacity-50"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" /> Parse Thread
          </button>

          <div className="space-y-2 pt-2">
            {(data?.messages ?? []).map((msg) => (
              <div key={msg.id} className="rounded-xl border border-slate-300/30 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {msg.speakerName} {msg.sentAtRaw ? `(${msg.sentAtRaw})` : ''}
                  </span>
                  <select
                    aria-label={`Speaker role for ${msg.speakerName}`}
                    value={msg.speakerRole}
                    onChange={(e) =>
                      updateSpeaker.mutate({ msgId: msg.id, speakerRole: e.target.value as SpeakerRole })
                    }
                    className="rounded-lg border border-slate-300/40 bg-transparent px-2 py-0.5 text-[11px]"
                  >
                    <option value="client">client</option>
                    <option value="team">team</option>
                    <option value="unknown">unknown</option>
                  </select>
                </div>
                <p className="mt-1 opacity-85">{msg.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Conflicts View */}
      {activeSubTab === 'conflicts' && (
        <div className="mt-3 space-y-2">
          {(data?.conflicts ?? []).map((cf) => (
            <div key={cf.id} className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                  {cf.slotId} ({cf.comparisonType})
                </span>
                <span className="font-bold">{cf.status}</span>
              </div>
              <p>{cf.reason}</p>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-slate-300/30 p-2">
                  Source A: {cf.evidenceAQuote ?? 'Existing claim'}
                </div>
                <div className="rounded-lg border border-slate-300/30 p-2">
                  Source B: {cf.evidenceBQuote ?? 'Incoming message'}
                </div>
              </div>
              {cf.status === 'OPEN' && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <input
                    aria-label="Resolution note"
                    value={resolutionNotes[cf.id] ?? ''}
                    onChange={(e) => setResolutionNotes({ ...resolutionNotes, [cf.id]: e.target.value })}
                    placeholder="Decision note..."
                    className="flex-1 rounded-lg border border-slate-300/40 bg-transparent px-2 py-1"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      resolveConflict.mutate({
                        conflictId: cf.id,
                        status: 'RESOLVED',
                        note: resolutionNotes[cf.id] ?? 'Resolved',
                      })
                    }
                    className="rounded-lg bg-[#147D5C] px-2.5 py-1 font-semibold text-white"
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      resolveConflict.mutate({
                        conflictId: cf.id,
                        status: 'DISMISSED',
                        note: resolutionNotes[cf.id] ?? 'Dismissed',
                      })
                    }
                    className="rounded-lg border border-slate-300/40 px-2.5 py-1"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Questions & Acceptance Criteria View */}
      {activeSubTab === 'questions' && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => planQuestions.mutate()}
              disabled={!isOnline || planQuestions.isPending}
              className="rounded-xl bg-[#147D5C] px-3 py-1.5 font-semibold text-white disabled:opacity-50"
            >
              Prioritize Questions (Max 7)
            </button>
            <button
              type="button"
              onClick={copyQuestions}
              disabled={openQuestions.length === 0}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300/40 px-3 py-1.5 font-semibold"
            >
              <ClipboardCopy className="h-3.5 w-3.5" /> Copy Questions
            </button>
          </div>

          {openQuestions.map((q) => (
            <div key={q.id} className="rounded-xl border border-slate-300/30 p-3 space-y-2">
              <div className="font-semibold">
                #{q.rankOrder}. {q.questionText}
              </div>
              <div className="text-[11px] opacity-70">{q.orderingReason}</div>
              {q.suggestedOptions.length > 0 && (
                <div className="space-y-1">
                  {q.suggestedOptions.map((opt) => (
                    <label key={opt.id} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`q-${q.id}`}
                        checked={selectedOptions[q.id] === opt.id}
                        onChange={() => {
                          setSelectedOptions({ ...selectedOptions, [q.id]: opt.id });
                          setCustomAnswers({ ...customAnswers, [q.id]: opt.label });
                        }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  aria-label={`Answer for question ${q.rankOrder}`}
                  value={customAnswers[q.id] ?? ''}
                  onChange={(e) => setCustomAnswers({ ...customAnswers, [q.id]: e.target.value })}
                  placeholder="Or type custom answer..."
                  className="flex-1 rounded-lg border border-slate-300/40 bg-transparent px-2 py-1"
                />
                <button
                  type="button"
                  onClick={() =>
                    submitAnswer.mutate({
                      qId: q.id,
                      selectedOptionId: selectedOptions[q.id],
                      answerText: customAnswers[q.id] || '',
                    })
                  }
                  disabled={!customAnswers[q.id]?.trim()}
                  className="rounded-lg bg-[#147D5C] px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                >
                  Save Answer
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reply Merge & Change Proposals View */}
      {activeSubTab === 'replies' && (
        <div className="mt-3 space-y-3">
          <label className="block font-semibold" htmlFor={`reply-input-${projectId}`}>
            Paste client reply
          </label>
          <textarea
            id={`reply-input-${projectId}`}
            rows={3}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Client wrote: Initial page load under 2 seconds, and use Stripe checkout."
            className="w-full rounded-xl border border-slate-300/40 bg-transparent p-2.5 text-xs"
          />
          <button
            type="button"
            onClick={() => submitReply.mutate()}
            disabled={!isOnline || replyText.trim().length < 5 || submitReply.isPending}
            className="rounded-xl bg-[#147D5C] px-3 py-1.5 font-semibold text-white disabled:opacity-50"
          >
            Extract Change Proposals
          </button>

          <div className="space-y-2 pt-2">
            {(data?.proposals ?? []).map((prop) => (
              <div key={prop.id} className="rounded-xl border border-slate-300/30 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    [{prop.changeType.toUpperCase()}] {prop.proposedValue}
                  </span>
                  <span className="text-[10px] font-bold">{prop.status}</span>
                </div>
                {prop.previousValue && (
                  <div className="text-[11px] opacity-70">Previous: {prop.previousValue}</div>
                )}
                <div className="text-[11px] italic opacity-80">
                  Evidence: &ldquo;{prop.supportingQuote}&rdquo;
                </div>
                {(prop.status === 'PENDING_REVIEW' || prop.status === 'NEEDS_CLARIFICATION') && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => decideProposal.mutate({ proposalId: prop.id, decision: 'ACCEPTED' })}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#147D5C] px-2.5 py-1 font-semibold text-white"
                    >
                      <Check className="h-3 w-3" /> Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => decideProposal.mutate({ proposalId: prop.id, decision: 'REJECTED' })}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1 text-rose-500"
                    >
                      <X className="h-3 w-3" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <DocumentsPanel projectId={projectId} csrfToken={csrfToken} claims={wsQuery.data?.claims ?? []} />
      <AnalyticsPanel projectId={projectId} />
      <Phase5Panel projectId={projectId} csrfToken={csrfToken} />
    </section>
  );
}
