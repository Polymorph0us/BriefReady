'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Clock, GitCompare } from 'lucide-react';
import type { AnalyticsDashboardResponse } from '@briefready/contracts';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export function AnalyticsPanel({ projectId }: { projectId: string }) {
  const [scope, setScope] = useState<'project' | 'org'>('project');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showDefs, setShowDefs] = useState(false);

  const query = useQuery<AnalyticsDashboardResponse>({
    queryKey: ['analytics', scope, projectId, fromDate, toDate],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (scope === 'project') params.set('projectId', projectId);
      if (fromDate) params.set('from', new Date(fromDate).toISOString());
      if (toDate) params.set('to', new Date(toDate).toISOString());
      const res = await fetch(`${API_BASE}/v1/analytics/dashboard?${params.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load analytics.');
      return res.json();
    },
  });

  const data = query.data;

  return (
    <section
      aria-label="Analytics and insights"
      className="mt-6 space-y-4 rounded-xl border border-slate-500/20 bg-slate-500/5 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4" />
          <h3 className="text-sm font-semibold">Analytics &amp; Insights (Phase 6)</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Analytics scope"
            value={scope}
            onChange={(e) => setScope(e.target.value as 'project' | 'org')}
            className="rounded border border-slate-500/30 bg-transparent px-2 py-1 text-[11px]"
          >
            <option value="project">This project</option>
            <option value="org">All org projects</option>
          </select>
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded border border-slate-500/30 bg-transparent px-2 py-1 text-[11px]"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded border border-slate-500/30 bg-transparent px-2 py-1 text-[11px]"
          />
          <button
            type="button"
            onClick={() => setShowDefs((v) => !v)}
            className="rounded border border-slate-500/30 px-2 py-1 text-[11px]"
          >
            {showDefs ? 'Hide definitions' : 'Definitions'}
          </button>
        </div>
      </div>

      {query.isLoading && <div className="opacity-70">Calculating metrics from ledger…</div>}
      {query.isError && <div className="text-rose-500">Failed to load analytics.</div>}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-500/20 p-3">
              <div className="flex items-center gap-1.5 opacity-70">
                <Clock className="h-3.5 w-3.5" /> Time to approval
              </div>
              <div className="mt-1 text-lg font-bold">
                {data.timeToApproval.averageHours !== null
                  ? `${data.timeToApproval.averageHours}h avg`
                  : 'No approvals'}
              </div>
              <div className="text-[10px] opacity-70">
                Median:{' '}
                {data.timeToApproval.medianHours !== null
                  ? `${data.timeToApproval.medianHours}h`
                  : '—'}{' '}
                · {data.timeToApproval.approvedCount} approved · {data.timeToApproval.pendingCount}{' '}
                pending
              </div>
            </div>

            <div className="rounded-lg border border-slate-500/20 p-3">
              <div className="flex items-center gap-1.5 opacity-70">
                <GitCompare className="h-3.5 w-3.5" /> Changes per project
              </div>
              <div className="mt-1 text-lg font-bold">
                {data.changesPerProject.avgIncomingRequestsPerProject} req/proj
              </div>
              <div className="text-[10px] opacity-70">
                {data.changesPerProject.totalIncomingRequests} incoming ·{' '}
                {data.changesPerProject.totalAcceptedChangeRequests} accepted ·{' '}
                {data.changesPerProject.totalRejectedRequests} rejected
              </div>
            </div>

            <div className="rounded-lg border border-slate-500/20 p-3">
              <div className="opacity-70">Classification breakdown</div>
              <div className="mt-1.5 grid grid-cols-2 gap-1 text-[10px]">
                <span>In scope: {data.changesPerProject.byClassification.IN_SCOPE}</span>
                <span>Scope change: {data.changesPerProject.byClassification.SCOPE_CHANGE}</span>
                <span>New request: {data.changesPerProject.byClassification.NEW_REQUEST}</span>
                <span>Unclear: {data.changesPerProject.byClassification.UNCLEAR}</span>
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-500/20 p-3">
            <div className="font-semibold">Most-missed clarification slots</div>
            {data.missedSlots.length === 0 ? (
              <div className="opacity-70">No missed clarification slots in the selected window.</div>
            ) : (
              <div className="space-y-1.5">
                {data.missedSlots.map((slot) => (
                  <div key={slot.slotKey} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium">{slot.slotKey}</span>
                      <span className="opacity-75">
                        {slot.totalOccurrences} occurrence(s) · {slot.percentageOfProjects}% of projects
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded bg-slate-500/15">
                      <div
                        className="h-full bg-[#147D5C]"
                        style={{ width: `${Math.min(100, slot.percentageOfProjects)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {showDefs && (
            <div className="space-y-1 rounded-lg border border-slate-500/20 p-3 text-[11px] opacity-80">
              <div>
                <strong>Missed slots:</strong> {data.definitions.missedSlots}
              </div>
              <div>
                <strong>Time to approval:</strong> {data.definitions.timeToApproval}
              </div>
              <div>
                <strong>Changes per project:</strong> {data.definitions.changesPerProject}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
