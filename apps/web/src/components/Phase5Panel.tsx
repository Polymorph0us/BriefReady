'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitCompare, Inbox, Link2, Search, ShieldCheck } from 'lucide-react';
import { ChangeClassification, ScopeSearchResult, SemanticDiff } from '@briefready/contracts';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export function Phase5Panel({
  projectId,
  csrfToken,
}: {
  projectId: string;
  csrfToken: string;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'baselines' | 'inbox' | 'search' | 'audit'>('baselines');
  const [msg, setMsg] = useState<string | null>(null);
  const [baselineName, setBaselineName] = useState('v1 Scope Baseline');
  const [shareEmail, setShareEmail] = useState('');
  const [createdPortalUrl, setCreatedPortalUrl] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<SemanticDiff | null>(null);
  const [changeText, setChangeText] = useState('');
  const [overrideClass, setOverrideClass] = useState<Record<string, ChangeClassification>>({});
  const [searchQ, setSearchQ] = useState('');
  const [searchResult, setSearchResult] = useState<ScopeSearchResult | null>(null);

  const baselinesQ = useQuery({
    queryKey: ['baselines', projectId],
    queryFn: async () => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/baselines`, { credentials: 'include' });
      if (!r.ok) throw new Error('Failed to load baselines');
      return r.json() as Promise<{
        baselines: Array<{ id: string; name: string }>;
        versions: Array<{ id: string; baselineId: string; versionNumber: number; canonicalHash: string }>;
      }>;
    },
  });

  const inboxQ = useQuery({
    queryKey: ['change-inbox', projectId],
    queryFn: async () => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/change-inbox`, { credentials: 'include' });
      if (!r.ok) throw new Error('Failed to load change inbox');
      return r.json() as Promise<{
        items: Array<{
          id: string;
          requestText: string;
          suggestedClassification: ChangeClassification;
          finalClassification: ChangeClassification | null;
          explanation: string;
          evidenceQuotes: string[];
          reviewStatus: string;
        }>;
        changeRequests: Array<{ id: string; classification: string; title: string; status: string }>;
      }>;
    },
  });

  const auditQ = useQuery({
    queryKey: ['audit-verify', projectId],
    enabled: tab === 'audit',
    queryFn: async () => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/audit/verify`, { credentials: 'include' });
      if (!r.ok) throw new Error('Failed to verify audit chain');
      return r.json() as Promise<{ totalEntries: number; valid: boolean; reason: string | null }>;
    },
  });

  const createBaseline = useMutation({
    mutationFn: async () => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/baselines`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ name: baselineName }),
      });
      if (!r.ok) throw new Error('Failed to create baseline');
      return r.json();
    },
    onSuccess: () => {
      setMsg('Immutable baseline version created.');
      void qc.invalidateQueries({ queryKey: ['baselines', projectId] });
    },
  });

  const createShareLink = useMutation({
    mutationFn: async (baselineVersionId: string) => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/share-links`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({
          baselineVersionId,
          ...(shareEmail ? { clientEmail: shareEmail } : {}),
          expiresInHours: 168,
        }),
      });
      if (!r.ok) throw new Error('Failed to create share link');
      return r.json() as Promise<{ portalPath: string }>;
    },
    onSuccess: (d) => {
      setCreatedPortalUrl(d.portalPath);
      setMsg('Share link generated (token hashed in DB).');
    },
  });

  const loadDiff = async (baselineId: string, fromId: string, toId: string) => {
    const r = await fetch(
      `${API_BASE}/v1/projects/${projectId}/baselines/${baselineId}/diff?from=${fromId}&to=${toId}`,
      { credentials: 'include' }
    );
    if (r.ok) setDiffResult((await r.json()) as SemanticDiff);
  };

  const classifyChange = useMutation({
    mutationFn: async () => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/change-inbox`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ requestText: changeText }),
      });
      if (!r.ok) throw new Error('Failed to classify change');
      return r.json();
    },
    onSuccess: () => {
      setChangeText('');
      void qc.invalidateQueries({ queryKey: ['change-inbox', projectId] });
    },
  });

  const reviewChange = useMutation({
    mutationFn: async (p: { itemId: string; finalClassification: ChangeClassification; decision: 'ACCEPTED' | 'REJECTED' }) => {
      const r = await fetch(`${API_BASE}/v1/projects/${projectId}/change-inbox/${p.itemId}/review`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({
          finalClassification: p.finalClassification,
          decision: p.decision,
        }),
      });
      if (!r.ok) throw new Error('Failed to review change');
      return r.json();
    },
    onSuccess: () => {
      setMsg('Review decision recorded in audit chain.');
      void qc.invalidateQueries({ queryKey: ['change-inbox', projectId] });
    },
  });

  const runScopeSearch = async () => {
    const r = await fetch(`${API_BASE}/v1/projects/${projectId}/scope-search`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ question: searchQ }),
    });
    if (r.ok) setSearchResult((await r.json()) as ScopeSearchResult);
  };

  const versions = baselinesQ.data?.versions ?? [];

  return (
    <div className="mt-4 rounded-2xl border border-slate-300/30 p-3 text-xs space-y-3">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Scope control tools">
        {(
          [
            ['baselines', 'Baselines & Diff', GitCompare],
            ['inbox', 'Change Inbox', Inbox],
            ['search', 'Was This Included?', Search],
            ['audit', 'Audit Chain', ShieldCheck],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
              tab === id ? 'bg-[#147D5C] text-white' : 'border border-slate-300/30'
            }`}
          >
            <Icon className="h-3 w-3" /> {label}
          </button>
        ))}
      </div>

      {msg && <div role="status" className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5">{msg}</div>}

      {tab === 'baselines' && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              value={baselineName}
              onChange={(e) => setBaselineName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300/40 bg-transparent px-2 py-1"
            />
            <button
              type="button"
              onClick={() => createBaseline.mutate()}
              className="rounded-lg bg-[#147D5C] px-2.5 py-1 font-semibold text-white"
            >
              Snapshot Baseline
            </button>
          </div>

          <div className="flex gap-2">
            <input
              value={shareEmail}
              onChange={(e) => setShareEmail(e.target.value)}
              placeholder="Client email (optional)"
              className="flex-1 rounded-lg border border-slate-300/40 bg-transparent px-2 py-1"
            />
          </div>

          {createdPortalUrl && (
            <div className="rounded-lg border border-emerald-500/30 p-2 font-mono text-[11px]">
              Portal link: {createdPortalUrl}
            </div>
          )}

          {versions.map((v) => (
            <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-300/30 p-2">
              <div>
                <div className="font-semibold">v{v.versionNumber}</div>
                <div className="font-mono text-[10px] opacity-70">{v.canonicalHash.slice(0, 16)}…</div>
              </div>
              <button
                type="button"
                onClick={() => createShareLink.mutate(v.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300/40 px-2 py-1"
              >
                <Link2 className="h-3 w-3" /> Share
              </button>
            </div>
          ))}

          {versions.length >= 2 && (
            <button
              type="button"
              onClick={() => loadDiff(versions[0].baselineId, versions[1].id, versions[0].id)}
              className="rounded-lg border border-[#147D5C] px-2.5 py-1 font-semibold text-[#147D5C]"
            >
              Compare v{versions[1].versionNumber} → v{versions[0].versionNumber}
            </button>
          )}

          {diffResult && (
            <div className="space-y-1 rounded-lg border border-slate-300/30 p-2">
              <div className="font-semibold">
                Diff v{diffResult.fromVersionNumber} → v{diffResult.toVersionNumber} (+{diffResult.summary.added} / -{diffResult.summary.removed} / ~{diffResult.summary.modified})
              </div>
              {diffResult.entries.map((e) => (
                <div key={e.slotId} className="font-mono text-[11px]">
                  {e.kind === 'added' ? '[+] ADDED' : e.kind === 'removed' ? '[-] REMOVED' : e.kind === 'modified' ? '[~] MODIFIED' : '[=] UNCHANGED'}{' '}
                  {e.slotId}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'inbox' && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              value={changeText}
              onChange={(e) => setChangeText(e.target.value)}
              placeholder="Paste incoming client request…"
              className="flex-1 rounded-lg border border-slate-300/40 bg-transparent px-2 py-1"
            />
            <button
              type="button"
              onClick={() => classifyChange.mutate()}
              disabled={changeText.trim().length < 5}
              className="rounded-lg bg-[#147D5C] px-2.5 py-1 font-semibold text-white disabled:opacity-50"
            >
              Classify
            </button>
          </div>
          {(inboxQ.data?.items ?? []).map((item) => (
            <div key={item.id} className="rounded-lg border border-slate-300/30 p-2 space-y-1">
              <div className="font-semibold">{item.requestText}</div>
              <div className="text-[11px] opacity-80">
                Suggested: <strong>{item.suggestedClassification}</strong> — {item.explanation}
              </div>
              {item.reviewStatus === 'PENDING_REVIEW' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <select
                    aria-label="Override classification"
                    value={overrideClass[item.id] ?? item.suggestedClassification}
                    onChange={(e) =>
                      setOverrideClass({ ...overrideClass, [item.id]: e.target.value as ChangeClassification })
                    }
                    className="rounded border border-slate-300/40 bg-transparent px-1.5 py-0.5"
                  >
                    <option value="IN_SCOPE">IN_SCOPE</option>
                    <option value="SCOPE_CHANGE">SCOPE_CHANGE</option>
                    <option value="NEW_REQUEST">NEW_REQUEST</option>
                    <option value="UNCLEAR">UNCLEAR</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      reviewChange.mutate({
                        itemId: item.id,
                        finalClassification: overrideClass[item.id] ?? item.suggestedClassification,
                        decision: 'ACCEPTED',
                      })
                    }
                    className="rounded bg-[#147D5C] px-2 py-0.5 text-white"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      reviewChange.mutate({
                        itemId: item.id,
                        finalClassification: overrideClass[item.id] ?? item.suggestedClassification,
                        decision: 'REJECTED',
                      })
                    }
                    className="rounded border border-rose-500/40 px-2 py-0.5 text-rose-500"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'search' && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Was X included in the approved scope?"
              className="flex-1 rounded-lg border border-slate-300/40 bg-transparent px-2 py-1"
            />
            <button
              type="button"
              onClick={runScopeSearch}
              disabled={searchQ.trim().length < 3}
              className="rounded-lg bg-[#147D5C] px-2.5 py-1 font-semibold text-white"
            >
              Search
            </button>
          </div>
          {searchResult && (
            <div className="rounded-lg border border-slate-300/30 p-2 space-y-1">
              <div className="font-semibold">Status: {searchResult.status}</div>
              <div>{searchResult.explanation}</div>
              {searchResult.baselineVersionNumber && (
                <div className="opacity-70">
                  Approved Baseline v{searchResult.baselineVersionNumber} ({searchResult.baselineHash?.slice(0, 12)}…)
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-lg border border-slate-300/30 p-2">
          {auditQ.data ? (
            <div>
              Chain status: <strong>{auditQ.data.valid ? 'VALID' : 'TAMPERED'}</strong> (
              {auditQ.data.totalEntries} entries)
              {auditQ.data.reason ? ` — ${auditQ.data.reason}` : ''}
            </div>
          ) : (
            <div>Checking audit chain…</div>
          )}
        </div>
      )}
    </div>
  );
}
