'use client';

import { useEffect } from 'react';
import { Clock, Trash2, X } from 'lucide-react';
import { useBriefStore } from '@/store/useBriefStore';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function HistoryDrawer({ open, onClose }: HistoryDrawerProps) {
  const {
    history,
    historyEnabled,
    setHistoryEnabled,
    currentBrief,
    loadFromHistory,
    deleteHistoryItem,
    clearHistory,
    theme,
  } = useBriefStore();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isDark = theme === 'dark';

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Local session history"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex h-full w-full max-w-md flex-col border-l backdrop-blur-2xl transition-colors ${
          isDark
            ? 'border-white/12 bg-[#0a1324]/92 text-slate-100 shadow-[0_0_60px_rgba(0,0,0,0.8)]'
            : 'border-white/80 bg-white/88 text-slate-900 shadow-[0_0_50px_rgba(15,23,42,0.18)]'
        }`}
      >
        <div
          className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${
            isDark ? 'border-white/10' : 'border-slate-200/75'
          }`}
        >
          <div>
            <h2 className="font-serif text-lg font-bold tracking-tight">Local Session History</h2>
            <p className={`mt-0.5 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Opt-in browser history (auto-expires after 7 days). Pasted requests go to the
              BriefReady server and, if configured, Groq (Zero Data Retention).
            </p>
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={historyEnabled}
                onChange={(e) => setHistoryEnabled(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#147D5C] focus:ring-[#147D5C]"
              />
              <span>Save brief history in this browser</span>
            </label>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className={`rounded-xl px-2.5 py-1 text-xs font-medium text-rose-500 transition ${
                  isDark ? 'hover:bg-rose-500/15' : 'hover:bg-rose-50'
                }`}
              >
                Clear All
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`rounded-xl p-1.5 transition ${
                isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
              }`}
              aria-label="Close history"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {history.length === 0 ? (
            <div
              className={`rounded-2xl border border-dashed p-8 text-center text-sm ${
                isDark
                  ? 'border-white/12 bg-white/[0.02] text-slate-400'
                  : 'border-slate-200 bg-white/50 text-slate-500'
              }`}
            >
              No analyzed briefs yet. Paste a client request to start your first audit.
            </div>
          ) : (
            history.map((item) => {
              const isActive = currentBrief?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`group rounded-2xl border p-3.5 backdrop-blur-md transition-all duration-200 ${
                    isActive
                      ? isDark
                        ? 'border-emerald-400/60 bg-emerald-500/12 shadow-[0_0_20px_rgba(16,185,129,0.18)]'
                        : 'border-[#147D5C]/60 bg-emerald-500/10 shadow-[0_8px_24px_-6px_rgba(20,125,92,0.18)]'
                      : isDark
                        ? 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08]'
                        : 'border-slate-200/80 bg-white/70 hover:border-emerald-500/40 hover:bg-white/95'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        loadFromHistory(item.id);
                        onClose();
                      }}
                      className="flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C]"
                    >
                      <div className="font-semibold leading-snug">{item.projectTitle}</div>
                      <p
                        className={`mt-1 line-clamp-2 text-xs ${
                          isDark ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        {item.rawText}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                          {item.stats.confirmedCount} Confirmed
                        </span>
                        <span className="rounded-full border border-amber-500/25 bg-amber-500/12 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                          {item.stats.unclearCount} Unclear
                        </span>
                        <span className="rounded-full border border-rose-500/25 bg-rose-500/12 px-2 py-0.5 font-medium text-[#D13B47] dark:text-rose-300">
                          {item.stats.missingCount} Missing
                        </span>
                      </div>
                      <div
                        className={`mt-2 flex items-center gap-1 text-[11px] ${
                          isDark ? 'text-slate-500' : 'text-slate-400'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        <span>{new Date(item.createdAt).toLocaleString()}</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteHistoryItem(item.id)}
                      className={`rounded-lg p-1.5 opacity-60 transition hover:text-rose-500 hover:opacity-100 ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-rose-50'
                      }`}
                      aria-label="Delete session"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
