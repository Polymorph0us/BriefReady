'use client';

import { Clock, Trash2, X } from 'lucide-react';
import { useBriefStore } from '@/store/useBriefStore';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function HistoryDrawer({ open, onClose }: HistoryDrawerProps) {
  const { history, currentBrief, loadFromHistory, deleteHistoryItem, clearHistory, theme } = useBriefStore();

  if (!open) return null;

  const isDark = theme === 'dark';

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
      <div
        className={`flex h-full w-full max-w-md flex-col shadow-2xl ${
          isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b px-5 py-4 ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div>
            <h2 className="text-base font-semibold">Local Session History</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Brief history stays in this browser. Pasted requests go to the BriefReady server and, if configured, Groq.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className={`rounded-lg px-2 py-1 text-xs font-medium text-rose-500 transition ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-rose-50'
                }`}
              >
                Clear All
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`rounded-lg p-1.5 ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
              aria-label="Close history"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {history.length === 0 ? (
            <div
              className={`rounded-xl border border-dashed p-8 text-center text-sm ${
                isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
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
                  className={`group rounded-xl border p-3.5 transition ${
                    isActive
                      ? isDark
                        ? 'border-emerald-500 bg-emerald-950/30'
                        : 'border-emerald-600 bg-emerald-50/70'
                      : isDark
                        ? 'border-slate-800 bg-slate-800/50 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        loadFromHistory(item.id);
                        onClose();
                      }}
                      className="flex-1 text-left"
                    >
                      <div className="font-medium leading-snug">{item.projectTitle}</div>
                      <p
                        className={`mt-1 line-clamp-2 text-xs ${
                          isDark ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        {item.rawText}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="rounded-full bg-emerald-600/15 px-2 py-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                          {item.stats.confirmedCount} Confirmed
                        </span>
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-400">
                          {item.stats.unclearCount} Unclear
                        </span>
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-medium text-rose-600 dark:text-rose-400">
                          {item.stats.missingCount} Missing
                        </span>
                      </div>
                      <div
                        className={`mt-2 flex items-center gap-1 text-[11px] ${
                          isDark ? 'text-slate-500' : 'text-slate-400'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        {new Date(item.createdAt).toLocaleString()}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteHistoryItem(item.id)}
                      className={`rounded-md p-1.5 opacity-60 transition hover:text-rose-500 hover:opacity-100 ${
                        isDark ? 'hover:bg-slate-800' : 'hover:bg-white'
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
