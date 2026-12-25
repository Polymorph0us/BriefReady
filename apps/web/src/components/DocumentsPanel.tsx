'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Download,
  FileText,
  Link2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ClaimView, DocumentEvidence, DocumentRecord } from '@briefready/contracts';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export function DocumentsPanel({
  projectId,
  csrfToken,
  claims,
}: {
  projectId: string;
  csrfToken: string;
  claims: ClaimView[];
}) {
  const queryClient = useQueryClient();
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [pageFilter, setPageFilter] = useState<string>('all');
  const [linkClaimByEv, setLinkClaimByEv] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const docsQuery = useQuery<{ documents: DocumentRecord[] }>({
    queryKey: ['documents', projectId],
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/documents`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load documents.');
      return res.json();
    },
  });

  const evidenceQuery = useQuery<{ evidence: DocumentEvidence[] }>({
    queryKey: ['document-evidence', selectedDocId, pageFilter],
    enabled: Boolean(selectedDocId),
    queryFn: async () => {
      const params = pageFilter !== 'all' ? `?pageNumber=${encodeURIComponent(pageFilter)}` : '';
      const res = await fetch(`${API_BASE}/v1/documents/${selectedDocId}/evidence${params}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load document evidence.');
      return res.json();
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['documents', projectId] });
    if (selectedDocId) {
      void queryClient.invalidateQueries({ queryKey: ['document-evidence', selectedDocId] });
    }
  };

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFeedback(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const contentBase64 = btoa(binary);

      const res = await fetch(`${API_BASE}/v1/projects/${projectId}/documents`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data?.error?.message || 'Upload failed.');
      } else {
        setSelectedDocId(data.document.id);
        setPageFilter('all');
        setFeedback(`Uploaded and parsed ${data.document.originalFilename} (${data.evidenceCount} evidence items).`);
        refresh();
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  const reprocessDoc = useMutation({
    mutationFn: async (docId: string) => {
      const res = await fetch(`${API_BASE}/v1/documents/${docId}/reprocess`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrfToken },
      });
      if (!res.ok) throw new Error('Reprocess failed.');
      return res.json();
    },
    onSuccess: (d) => {
      setFeedback(`Reprocessed v${d.document.version} (${d.evidenceCount} evidence items).`);
      refresh();
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const deleteDoc = useMutation({
    mutationFn: async (docId: string) => {
      const res = await fetch(`${API_BASE}/v1/documents/${docId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrfToken },
      });
      if (!res.ok) throw new Error('Delete failed.');
      return res.json();
    },
    onSuccess: (_, docId) => {
      if (selectedDocId === docId) setSelectedDocId(null);
      setFeedback('Document deleted and storage cleaned up.');
      refresh();
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const updateReview = useMutation({
    mutationFn: async (p: { evidenceId: string; reviewStatus: 'VERIFIED' | 'REJECTED' }) => {
      const res = await fetch(`${API_BASE}/v1/document-evidence/${p.evidenceId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ reviewStatus: p.reviewStatus }),
      });
      if (!res.ok) throw new Error('Failed to update review status.');
      return res.json();
    },
    onSuccess: () => refresh(),
  });

  const linkToClaim = useMutation({
    mutationFn: async (p: { claimId: string; evidenceId: string }) => {
      const res = await fetch(`${API_BASE}/v1/claims/${p.claimId}/document-evidence`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ evidenceId: p.evidenceId }),
      });
      if (!res.ok) throw new Error('Failed to link evidence to claim.');
      return res.json();
    },
    onSuccess: () => {
      setFeedback('Evidence linked to claim.');
      refresh();
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const docs = docsQuery.data?.documents ?? [];
  const selectedDoc = docs.find((d) => d.id === selectedDocId) ?? null;
  const evItems = evidenceQuery.data?.evidence ?? [];
  const pageOptions =
    selectedDoc?.fileType === 'pdf' && selectedDoc.pageCount
      ? Array.from({ length: selectedDoc.pageCount }, (_, i) => i + 1)
      : [];

  return (
    <section
      aria-label="Documents and evidence viewer"
      className="mt-6 space-y-4 rounded-xl border border-slate-500/20 bg-slate-500/5 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4" />
          <h3 className="text-sm font-semibold">Documents &amp; Evidence Viewer (Phase 6)</h3>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:opacity-90 dark:bg-slate-100 dark:text-slate-900">
          <Upload className="h-3.5 w-3.5" />
          {uploading ? 'Uploading...' : 'Upload PDF / DOCX'}
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            disabled={uploading}
            onChange={handleFileSelect}
          />
        </label>
      </div>

      {feedback && (
        <div role="status" className="rounded-lg border border-slate-500/20 px-3 py-2 text-[11px]">
          {feedback}
        </div>
      )}

      {docsQuery.isLoading && <div className="opacity-70">Loading documents...</div>}
      {docsQuery.isError && <div className="text-rose-500">Failed to load documents.</div>}

      {!docsQuery.isLoading && docs.length === 0 && (
        <div className="rounded-lg border border-dashed border-slate-500/30 p-4 text-center opacity-70">
          No documents uploaded yet. Upload a PDF or DOCX (max 10 MiB) to extract traceable evidence.
        </div>
      )}

      {docs.length > 0 && (
        <div className="grid gap-2">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                selectedDocId === doc.id ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-500/20'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedDocId(doc.id);
                  setPageFilter('all');
                }}
                className="text-left hover:underline"
              >
                <div className="font-semibold">
                  {doc.originalFilename}{' '}
                  <span className="rounded bg-slate-500/15 px-1.5 py-0.5 text-[10px] uppercase">
                    {doc.fileType}
                  </span>
                </div>
                <div className="text-[10px] opacity-70">
                  v{doc.version} · {doc.status} · {doc.parserVersion} ·{' '}
                  {doc.fileType === 'pdf'
                    ? `${doc.pageCount ?? 0} page(s)`
                    : `${doc.paragraphCount ?? 0} block(s)`}
                </div>
              </button>
              <div className="flex items-center gap-1.5">
                <a
                  href={`${API_BASE}/v1/documents/${doc.id}/download`}
                  className="inline-flex items-center gap-1 rounded border border-slate-500/30 px-2 py-1 hover:bg-slate-500/10"
                  title="Download original"
                >
                  <Download className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => reprocessDoc.mutate(doc.id)}
                  className="inline-flex items-center gap-1 rounded border border-slate-500/30 px-2 py-1 hover:bg-slate-500/10"
                  title="Reprocess document"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteDoc.mutate(doc.id)}
                  className="inline-flex items-center gap-1 rounded border border-rose-500/30 px-2 py-1 text-rose-500 hover:bg-rose-500/10"
                  title="Delete document"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedDoc && (
        <div className="space-y-3 rounded-lg border border-slate-500/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold">
              Evidence: {selectedDoc.originalFilename} (SHA-256: {selectedDoc.sha256Hash.slice(0, 12)}…)
            </div>
            {pageOptions.length > 0 && (
              <label className="flex items-center gap-1.5 text-[11px]">
                Jump to page:
                <select
                  aria-label="Filter by PDF page"
                  value={pageFilter}
                  onChange={(e) => setPageFilter(e.target.value)}
                  className="rounded border border-slate-500/30 bg-transparent px-2 py-1"
                >
                  <option value="all">All pages</option>
                  {pageOptions.map((p) => (
                    <option key={p} value={String(p)}>
                      Page {p}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {evidenceQuery.isLoading && <div className="opacity-70">Loading extracted evidence…</div>}
          {!evidenceQuery.isLoading && evItems.length === 0 && (
            <div className="opacity-70">No extracted evidence items for this selection.</div>
          )}

          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {evItems.map((ev) => (
              <div key={ev.id} className="space-y-1.5 rounded-lg border border-slate-500/20 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] opacity-75">
                    {ev.fileType === 'pdf' && ev.pageNumber !== null
                      ? `Page ${ev.pageNumber}`
                      : ev.paragraphId || 'Paragraph'}
                    {ev.headingPath ? ` · ${ev.headingPath}` : ''} · {ev.sectionType}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      ev.reviewStatus === 'VERIFIED'
                        ? 'bg-emerald-500/15 text-emerald-600'
                        : ev.reviewStatus === 'REJECTED'
                          ? 'bg-rose-500/15 text-rose-500'
                          : 'bg-slate-500/15 opacity-80'
                    }`}
                  >
                    {ev.reviewStatus}
                  </span>
                </div>
                <p className="whitespace-pre-wrap leading-relaxed">{ev.excerpt}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => updateReview.mutate({ evidenceId: ev.id, reviewStatus: 'VERIFIED' })}
                    className="inline-flex items-center gap-1 rounded bg-[#147D5C] px-2 py-0.5 text-[10px] font-semibold text-white"
                  >
                    <Check className="h-3 w-3" /> Verify
                  </button>
                  <button
                    type="button"
                    onClick={() => updateReview.mutate({ evidenceId: ev.id, reviewStatus: 'REJECTED' })}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-0.5 text-[10px] text-rose-500"
                  >
                    <X className="h-3 w-3" /> Reject
                  </button>
                  {claims.length > 0 && (
                    <div className="ml-auto flex items-center gap-1">
                      <select
                        aria-label="Select claim to link"
                        value={linkClaimByEv[ev.id] || ''}
                        onChange={(e) =>
                          setLinkClaimByEv((prev) => ({ ...prev, [ev.id]: e.target.value }))
                        }
                        className="max-w-[180px] rounded border border-slate-500/30 bg-transparent px-1.5 py-0.5 text-[10px]"
                      >
                        <option value="">Link to claim…</option>
                        {claims.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title.slice(0, 40)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!linkClaimByEv[ev.id]}
                        onClick={() =>
                          linkToClaim.mutate({
                            claimId: linkClaimByEv[ev.id],
                            evidenceId: ev.id,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-500/30 px-2 py-0.5 text-[10px] disabled:opacity-40"
                      >
                        <Link2 className="h-3 w-3" /> Link
                      </button>
                    </div>
                  )}
                </div>
                {ev.linkedClaimIds.length > 0 && (
                  <div className="text-[10px] opacity-70">
                    Linked claims: {ev.linkedClaimIds.length}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
