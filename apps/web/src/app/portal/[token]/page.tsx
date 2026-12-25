'use client';

import { use, useEffect, useState } from 'react';
import { PortalAnswerChoice } from '@briefready/contracts';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

interface PortalData {
  project: { id: string; name: string; templateHint: string };
  version: {
    id: string;
    versionNumber: number;
    canonicalHash: string;
    claimsSnapshot: Array<{ id: string; slotId: string; title: string; state: string; category: string }>;
  };
  questions: Array<{
    id: string;
    questionText: string;
    status: string;
  }>;
  approvals: Array<{ approverEmail: string; versionHash: string; approvedAt: string }>;
  expiresAt: string;
}

export default function ClientPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [answers, setAnswers] = useState<Record<string, { choice: PortalAnswerChoice; text: string; context: string }>>({});
  const [approverEmail, setApproverEmail] = useState('');
  const [approverName, setApproverName] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [newRequestText, setNewRequestText] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/v1/portal/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || 'Share link unavailable.');
        if (active) setData(json as PortalData);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const submitAnswers = async () => {
    if (!data) return;
    const payload = data.questions.map((q) => ({
      questionId: q.id,
      choice: answers[q.id]?.choice ?? 'you_decide',
      answerText: answers[q.id]?.text || undefined,
      context: answers[q.id]?.context || undefined,
    }));
    const res = await fetch(`${API_BASE}/v1/portal/${encodeURIComponent(token)}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: payload }),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatus(json.error?.message || 'Could not submit answers.');
      return;
    }
    setStatus(`Saved ${json.submitted} answer(s). Thank you!`);
  };

  const requestCode = async () => {
    const res = await fetch(`${API_BASE}/v1/portal/${encodeURIComponent(token)}/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: approverEmail }),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatus(json.error?.message || 'Failed to send verification code.');
      return;
    }
    setStatus(
      json.devVerificationCode
        ? `Verification code sent (dev code: ${json.devVerificationCode}).`
        : 'Verification code sent to your email.'
    );
  };

  const approveBaseline = async () => {
    if (!data) return;
    const res = await fetch(`${API_BASE}/v1/portal/${encodeURIComponent(token)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        versionId: data.version.id,
        versionHash: data.version.canonicalHash,
        approverEmail,
        approverName,
        verificationCode,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatus(json.error?.message || 'Approval failed.');
      return;
    }
    setStatus(`Approved baseline v${data.version.versionNumber} (${data.version.canonicalHash.slice(0, 12)}…).`);
  };

  const submitChangeRequest = async () => {
    const res = await fetch(`${API_BASE}/v1/portal/${encodeURIComponent(token)}/change-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestText: newRequestText, submittedBy: approverEmail || 'client' }),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatus(json.error?.message || 'Could not submit request.');
      return;
    }
    setNewRequestText('');
    setStatus('New request sent to the team change inbox for review.');
  };

  if (error) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div role="alert" className="rounded-2xl border border-rose-300 bg-rose-50 p-6 text-rose-800">
          <h1 className="text-lg font-bold">Share Link Unavailable</h1>
          <p className="mt-1 text-sm">{error}</p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-sm text-slate-600">
        Loading shared project baseline…
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-8 text-slate-900">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#147D5C]">
          BriefReady Client Portal · No Account Required
        </p>
        <h1 className="mt-1 font-serif text-2xl font-bold">{data.project.name}</h1>
        <p className="mt-1 text-xs text-slate-600">
          Baseline v{data.version.versionNumber} · Hash:{' '}
          <code className="font-mono">{data.version.canonicalHash.slice(0, 16)}…</code>
        </p>
      </header>

      {status && (
        <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          {status}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="font-semibold">Shared Scope Baseline (v{data.version.versionNumber})</h2>
        <ul className="space-y-2 text-sm">
          {data.version.claimsSnapshot.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 p-2.5">
              <span>{c.title}</span>
              <span className="shrink-0 rounded-full border border-slate-200 px-2 py-0.5 text-xs font-medium">
                {c.state}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {data.questions.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="font-semibold">Clarification Questions</h2>
          {data.questions.map((q) => {
            const current = answers[q.id] ?? { choice: 'specific' as PortalAnswerChoice, text: '', context: '' };
            return (
              <fieldset key={q.id} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
                <legend className="font-medium">{q.questionText}</legend>
                <div className="flex flex-wrap gap-3 text-xs">
                  {(['specific', 'not_sure', 'you_decide'] as const).map((choice) => (
                    <label key={choice} className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name={`portal-${q.id}`}
                        checked={current.choice === choice}
                        onChange={() =>
                          setAnswers({ ...answers, [q.id]: { ...current, choice } })
                        }
                      />
                      <span>
                        {choice === 'specific'
                          ? 'Specific answer'
                          : choice === 'not_sure'
                            ? 'Not sure'
                            : 'You decide'}
                      </span>
                    </label>
                  ))}
                </div>
                {current.choice === 'specific' && (
                  <input
                    value={current.text}
                    onChange={(e) =>
                      setAnswers({ ...answers, [q.id]: { ...current, text: e.target.value } })
                    }
                    placeholder="Your answer…"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                )}
                <input
                  value={current.context}
                  onChange={(e) =>
                    setAnswers({ ...answers, [q.id]: { ...current, context: e.target.value } })
                  }
                  placeholder="Optional extra context…"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
              </fieldset>
            );
          })}
          <button
            type="button"
            onClick={submitAnswers}
            className="w-full rounded-xl bg-[#147D5C] px-4 py-2.5 text-sm font-semibold text-white"
          >
            Submit Answers
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="font-semibold">Approve Baseline v{data.version.versionNumber}</h2>
        <p className="text-xs text-slate-600">
          This records an auditable agreement bound to hash{' '}
          <code className="font-mono">{data.version.canonicalHash.slice(0, 12)}…</code> (not a
          legally certified electronic signature).
        </p>
        <input
          value={approverName}
          onChange={(e) => setApproverName(e.target.value)}
          placeholder="Your full name"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="flex gap-2">
          <input
            type="email"
            value={approverEmail}
            onChange={(e) => setApproverEmail(e.target.value)}
            placeholder="Your email"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={requestCode}
            disabled={!approverEmail}
            className="rounded-lg border border-[#147D5C] px-3 py-2 text-xs font-semibold text-[#147D5C] disabled:opacity-50"
          >
            Send Code
          </button>
        </div>
        <input
          value={verificationCode}
          onChange={(e) => setVerificationCode(e.target.value)}
          placeholder="6-digit verification code"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={approveBaseline}
          disabled={!approverName || !approverEmail || !verificationCode}
          className="w-full rounded-xl bg-[#147D5C] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          Approve Exact Version
        </button>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="font-semibold">Submit a New Request</h2>
        <textarea
          rows={3}
          value={newRequestText}
          onChange={(e) => setNewRequestText(e.target.value)}
          placeholder="Need to change or add something after approval? Describe it here…"
          className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
        />
        <button
          type="button"
          onClick={submitChangeRequest}
          disabled={newRequestText.trim().length < 5}
          className="rounded-xl border border-slate-400 px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          Send to Change Inbox
        </button>
      </section>
    </main>
  );
}
