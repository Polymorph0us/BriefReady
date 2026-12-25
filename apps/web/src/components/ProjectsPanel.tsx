'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderKanban, LogIn, LogOut, Plus, Save, X } from 'lucide-react';
import { AuthUser, JobProgressEvent, ProjectDto } from '@briefready/contracts';
import { ProjectWorkspace } from '@/components/ProjectWorkspace';
import { useBriefStore } from '@/store/useBriefStore';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const ACTIVE_JOB_STORAGE_KEY = 'briefready_active_job_id';

interface MeResponse {
  user: AuthUser;
  csrfToken: string;
}

export function ProjectsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { rawText, templateHint, theme } = useBriefStore();
  const isDark = theme === 'dark';

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? window.sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY) : null
  );
  const [jobProgress, setJobProgress] = useState<JobProgressEvent | null>(null);
  const [jobClaims, setJobClaims] = useState<Array<{ id: string; title: string; state: string }>>([]);

  const meQuery = useQuery<MeResponse | null>({
    queryKey: ['auth', 'me'],
    enabled: open,
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/v1/auth/me`, { credentials: 'include' });
      if (res.status === 401) return null;
      if (!res.ok) throw new Error('Unable to fetch session.');
      return res.json();
    },
  });

  const projectsQuery = useQuery<{ items: ProjectDto[] }>({
    queryKey: ['projects'],
    enabled: open && Boolean(meQuery.data),
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/v1/projects`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load projects.');
      return res.json();
    },
  });

  const authMutation = useMutation({
    mutationFn: async () => {
      const endpoint = mode === 'login' ? '/v1/auth/login' : '/v1/auth/register';
      const body =
        mode === 'login' ? { email, password } : { email, password, name, orgName };
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Authentication failed.');
      return json as MeResponse;
    },
    onSuccess: (data) => {
      setStatusMessage(null);
      queryClient.setQueryData(['auth', 'me'], data);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => setStatusMessage(err.message),
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      const csrf = meQuery.data?.csrfToken ?? '';
      await fetch(`${API_BASE}/v1/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrf },
      });
    },
    onSuccess: () => {
      queryClient.setQueryData(['auth', 'me'], null);
      queryClient.removeQueries({ queryKey: ['projects'] });
    },
  });

  const createProjectMutation = useMutation({
    mutationFn: async () => {
      const csrf = meQuery.data?.csrfToken ?? '';
      const res = await fetch(`${API_BASE}/v1/projects`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ name: newProjectName.trim(), templateHint }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Failed to create project.');
      return json as ProjectDto;
    },
    onSuccess: (created) => {
      setNewProjectName('');
      setSelectedProjectId(created.id);
      setStatusMessage(`Created project "${created.name}".`);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => setStatusMessage(err.message),
  });

  const saveSourceMutation = useMutation({
    mutationFn: async () => {
      const targetId = selectedProjectId || projectsQuery.data?.items[0]?.id;
      if (!targetId) throw new Error('Select or create a project first.');
      const csrf = meQuery.data?.csrfToken ?? '';
      const res = await fetch(`${API_BASE}/v1/projects/${targetId}/sources`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ provenance: 'request', text: rawText.trim(), analyze: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Failed to save source.');
      return json as { jobId?: string | null; runId?: string | null };
    },
    onSuccess: (data) => {
      if (data.jobId) {
        setActiveJobId(data.jobId);
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(ACTIVE_JOB_STORAGE_KEY, data.jobId);
        }
        setStatusMessage('Source saved. Background analysis queued.');
      } else {
        setStatusMessage('Source saved and analyzed in project.');
      }
    },
    onError: (err: Error) => setStatusMessage(err.message),
  });

  useEffect(() => {
    if (!activeJobId || !meQuery.data) return;
    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const loadResults = async (jobId: string) => {
      const res = await fetch(`${API_BASE}/v1/jobs/${jobId}/results`, { credentials: 'include' });
      if (res.ok && !cancelled) {
        const data = (await res.json()) as { claims?: Array<{ id: string; title: string; state: string }> };
        setJobClaims(data.claims ?? []);
      }
    };

    const pollOnce = async () => {
      const res = await fetch(`${API_BASE}/v1/jobs/${activeJobId}`, { credentials: 'include' });
      if (!res.ok || cancelled) return;
      const ev = (await res.json()) as JobProgressEvent;
      setJobProgress(ev);
      if (ev.state === 'COMPLETED') {
        if (pollTimer) clearInterval(pollTimer);
        await loadResults(activeJobId);
      } else if (ev.state === 'DEAD_LETTER' || ev.state === 'CANCELLED' || ev.state === 'FAILED') {
        if (pollTimer) clearInterval(pollTimer);
      }
    };

    const es =
      typeof EventSource !== 'undefined'
        ? new EventSource(`${API_BASE}/v1/jobs/${activeJobId}/events`, { withCredentials: true })
        : null;

    if (es) {
      es.onmessage = (msg) => {
        if (cancelled) return;
        const ev = JSON.parse(msg.data) as JobProgressEvent;
        setJobProgress(ev);
        if (ev.state === 'COMPLETED') {
          es.close();
          void loadResults(activeJobId);
        } else if (ev.state === 'DEAD_LETTER' || ev.state === 'CANCELLED' || ev.state === 'FAILED') {
          es.close();
        }
      };
      es.onerror = () => {
        es.close();
        if (!pollTimer && !cancelled) {
          void pollOnce();
          pollTimer = setInterval(() => void pollOnce(), 1500);
        }
      };
    } else {
      void pollOnce();
      pollTimer = setInterval(() => void pollOnce(), 1500);
    }

    return () => {
      cancelled = true;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [activeJobId, meQuery.data]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Workspace & Projects"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex h-full w-full max-w-xl flex-col border-l p-5 backdrop-blur-2xl ${
          isDark
            ? 'border-white/12 bg-[#0a1324]/95 text-slate-100'
            : 'border-white/80 bg-white/95 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200/20 pb-3">
          <div className="flex items-center gap-2">
            <FolderKanban className="h-4 w-4 text-[#147D5C]" />
            <h2 className="font-serif text-lg font-bold">Account & Projects</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close workspace panel">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex-1 space-y-4 overflow-y-auto">
          {!meQuery.data ? (
            <div className="space-y-3">
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={`rounded-lg px-3 py-1 font-medium ${mode === 'login' ? 'bg-[#147D5C] text-white' : 'border border-slate-300/40'}`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className={`rounded-lg px-3 py-1 font-medium ${mode === 'register' ? 'bg-[#147D5C] text-white' : 'border border-slate-300/40'}`}
                >
                  Create Org
                </button>
            </div>
              {mode === 'register' && (
                <>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full rounded-xl border border-slate-300/40 bg-transparent px-3 py-2 text-sm"
                  />
                  <input
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Organisation name"
                    className="w-full rounded-xl border border-slate-300/40 bg-transparent px-3 py-2 text-sm"
                  />
                </>
              )}
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                type="email"
                className="w-full rounded-xl border border-slate-300/40 bg-transparent px-3 py-2 text-sm"
              />
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 8 chars)"
                type="password"
                className="w-full rounded-xl border border-slate-300/40 bg-transparent px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => authMutation.mutate()}
                disabled={authMutation.isPending}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#147D5C] px-4 py-2 text-sm font-semibold text-white"
              >
                <LogIn className="h-4 w-4" />
                <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs">
                <div>
                  <div className="font-semibold">{meQuery.data.user.name}</div>
                  <div className="opacity-75">
                    {meQuery.data.user.orgName} ({meQuery.data.user.role})
                </div>
              </div>
                <button
                  type="button"
                  onClick={() => logoutMutation.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300/30 px-2.5 py-1"
                >
                  <LogOut className="h-3 w-3" /> Sign Out
                </button>
            </div>

              <div className="flex gap-2">
                <input
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="New project name"
                  className="flex-1 rounded-xl border border-slate-300/40 bg-transparent px-3 py-1.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => createProjectMutation.mutate()}
                  disabled={!newProjectName.trim() || createProjectMutation.isPending}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#147D5C] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Create
                </button>
            </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
                  Projects ({projectsQuery.data?.items.length ?? 0})
              </div>
                {(projectsQuery.data?.items ?? []).map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => setSelectedProjectId(proj.id)}
                    className={`w-full rounded-xl border p-2.5 text-left text-xs ${
                      (selectedProjectId || projectsQuery.data?.items[0]?.id) === proj.id
                        ? 'border-[#147D5C] bg-emerald-500/10'
                        : 'border-slate-300/30'
                    }`}
                  >
                    <div className="font-semibold">{proj.name}</div>
                    <div className="opacity-70">v{proj.version} · {proj.templateHint}</div>
                  </button>
                ))}
            </div>

              {rawText.trim().length >= 10 && (
                <button
                  type="button"
                  onClick={() => saveSourceMutation.mutate()}
                  disabled={saveSourceMutation.isPending}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#147D5C] px-4 py-2 text-xs font-semibold text-[#147D5C]"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Current Request to Selected Project</span>
                </button>
              )}

              {jobProgress && (
                <div className="rounded-xl border border-slate-300/30 p-3 text-xs space-y-1">
                  <div className="font-semibold">
                    Job: {jobProgress.state}
                    {jobProgress.currentStage ? ` (${jobProgress.currentStage})` : ''}
                </div>
                  {jobClaims.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <div className="opacity-70">Verified Ledger Claims ({jobClaims.length}):</div>
                      {jobClaims.slice(0, 6).map((c) => (
                        <div key={c.id} className="flex justify-between gap-2">
                          <span className="truncate">{c.title}</span>
                          <span className="font-medium">{c.state}</span>
                      </div>
                      ))}
                  </div>
                  )}
              </div>
              )}
              {(selectedProjectId || projectsQuery.data?.items[0]?.id) && (
                <ProjectWorkspace
                  projectId={selectedProjectId || projectsQuery.data!.items[0].id}
                  csrfToken={meQuery.data?.csrfToken ?? ''}
                  isDark={isDark}
                />
              )}
            </div>
          )}

          {statusMessage && (
            <p className="rounded-xl border border-slate-300/30 p-2.5 text-xs">{statusMessage}</p>
          )}
        </div>
      </div>
    </div>
  );
}
