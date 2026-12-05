'use client';

import { FileCheck2, History, Moon, Plus, Sun } from 'lucide-react';
import { useBriefStore } from '@/store/useBriefStore';

interface HeaderProps {
  onOpenHistory: () => void;
}

export function Header({ onOpenHistory }: HeaderProps) {
  const { currentBrief, history, theme, toggleTheme, resetToPaste, isAnalyzing } = useBriefStore();

  const currentStep = isAnalyzing ? 2 : currentBrief ? 3 : 1;

  return (
    <header className="no-print sticky top-0 z-30 border-b border-emerald-950/15 bg-[#102B23] text-white shadow-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={resetToPaste}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-90"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#147D5C] text-white shadow-inner">
            <FileCheck2 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-serif text-lg font-bold tracking-tight">BriefReady</span>
              <span className="hidden rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-emerald-200 sm:inline-block">
                Zero Silent Assumptions
              </span>
            </div>
            <p className="hidden text-xs text-emerald-100/70 sm:block">
              Verified client briefs &amp; follow-up questions
            </p>
          </div>
        </button>

        {/* 4-Step Flow Indicator */}
        <nav aria-label="Workflow steps" className="hidden items-center gap-1.5 text-xs lg:flex">
          {[
            { step: 1, label: '1. Paste' },
            { step: 2, label: '2. Analyze' },
            { step: 3, label: '3. Review' },
            { step: 4, label: '4. Edit & Export' },
          ].map((s, idx) => {
            const active =
              currentStep === s.step || (currentStep === 3 && s.step === 4 && Boolean(currentBrief));
            const completed = currentStep > s.step;
            return (
              <div key={s.step} className="flex items-center gap-1.5">
                <span
                  className={`rounded-full px-2.5 py-1 font-medium transition-colors ${
                    active
                      ? 'bg-[#147D5C] text-white'
                      : completed
                        ? 'bg-emerald-900/70 text-emerald-200'
                        : 'bg-white/5 text-emerald-100/50'
                  }`}
                >
                  {s.label}
                </span>
                {idx < 3 && <span className="text-emerald-100/30">→</span>}
              </div>
            );
          })}
        </nav>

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
