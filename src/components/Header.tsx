'use client';

import { History, Moon, Plus, Sun } from 'lucide-react';
import { useBriefStore } from '@/store/useBriefStore';

interface HeaderProps {
  onOpenHistory: () => void;
}

export function Header({ onOpenHistory }: HeaderProps) {
  const { currentBrief, history, theme, toggleTheme, resetToPaste } = useBriefStore();

  return (
    <header className="no-print sticky top-0 z-30 border-b border-emerald-950/15 bg-[#102B23] text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={resetToPaste}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-90"
        >
          <span className="font-serif text-xl font-bold tracking-tight">BriefReady</span>
          <span className="hidden text-xs text-emerald-200/70 sm:inline-block">
            · Zero Silent Assumptions
          </span>
        </button>

        <div className="flex items-center gap-2">
          {currentBrief && (
            <button
              type="button"
              onClick={resetToPaste}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#147D5C] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-600"
            >
              <Plus className="h-3.5 w-3.5" />
              New Brief
            </button>
          )}

          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-emerald-50 transition hover:bg-white/10"
            title="Local session history"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
            {history.length > 0 && (
              <span className="rounded-full bg-white/15 px-1.5 py-0.2 text-[10px]">
                {history.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-emerald-100 transition hover:bg-white/10"
            aria-label="Toggle color theme"
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
