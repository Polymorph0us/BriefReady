'use client';

import { History, Moon, Plus, Sun } from 'lucide-react';
import { useBriefStore } from '@/store/useBriefStore';

interface HeaderProps {
  onOpenHistory: () => void;
}

export function Header({ onOpenHistory }: HeaderProps) {
  const { currentBrief, history, theme, toggleTheme, resetToPaste, isAnalyzing } = useBriefStore();

  const currentStep = isAnalyzing ? 2 : currentBrief ? 3 : 1;

  return (
    <header className="no-print sticky top-0 z-30 border-b border-emerald-950/20 bg-[#102B23] text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={resetToPaste}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-90"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#147D5C] font-serif text-sm font-bold text-white">
            B
          </span>
          <span className="font-serif text-lg font-bold tracking-tight">BriefReady</span>
        </button>

        {/* Quiet Workflow Stepper */}
        <nav aria-label="Workflow steps" className="hidden items-center gap-2 text-xs md:flex">
          {[
            { step: 1, label: '1. Paste' },
            { step: 2, label: '2. Analyze' },
            { step: 3, label: '3. Review' },
            { step: 4, label: '4. Export' },
          ].map((s, idx) => {
            const active =
              currentStep === s.step || (currentStep === 3 && s.step === 4 && Boolean(currentBrief));
            return (
              <div key={s.step} className="flex items-center gap-2">
                <span
                  className={
                    active ? 'font-semibold text-white' : 'text-emerald-100/45'
                  }
                >
                  {s.label}
                </span>
                {idx < 3 && <span className="text-emerald-100/25">/</span>}
              </div>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          {currentBrief && (
            <button
              type="button"
              onClick={resetToPaste}
              className="inline-flex items-center gap-1 rounded-lg bg-[#147D5C] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-600"
            >
              <Plus className="h-3.5 w-3.5" />
              New Brief
            </button>
          )}

          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-emerald-50 transition hover:bg-white/10"
            title="Local session history"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">History</span>
            {history.length > 0 && (
              <span className="rounded-full bg-white/15 px-1.5 text-[10px]">{history.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-emerald-100 transition hover:bg-white/10"
            aria-label="Toggle color theme"
          >
            {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </header>
  );
}
