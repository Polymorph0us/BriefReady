'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { FolderKanban, History, Moon, Plus, Sun } from 'lucide-react';
import { useBriefStore } from '@/store/useBriefStore';

interface HeaderProps {
  onOpenHistory: () => void;
  onOpenProjects: () => void;
}

type NavStage = 'paste' | 'analyze' | 'review';

const STAGES: Array<{ id: NavStage; label: string }> = [
  { id: 'paste', label: 'Paste' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'review', label: 'Review & Export' },
];

export function Header({ onOpenHistory, onOpenProjects }: HeaderProps) {
  const {
    currentBrief,
    history,
    theme,
    toggleTheme,
    resetToPaste,
    isAnalyzing,
    rawText,
    analyzeRawText,
  } = useBriefStore();

  const isDark = theme === 'dark';
  const activeStage: NavStage = isAnalyzing ? 'analyze' : currentBrief ? 'review' : 'paste';

  const navContainerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<NavStage, HTMLButtonElement | null>>({
    paste: null,
    analyze: null,
    review: null,
  });
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const updateIndicator = useCallback(() => {
    const container = navContainerRef.current;
    const activeButton = tabRefs.current[activeStage];
    if (!container || !activeButton) return;
    setIndicator({
      left: activeButton.offsetLeft,
      width: activeButton.offsetWidth,
      ready: true,
    });
  }, [activeStage]);

  useLayoutEffect(() => {
    updateIndicator();
    const container = navContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateIndicator);
      return () => window.removeEventListener('resize', updateIndicator);
    }
    const observer = new ResizeObserver(() => updateIndicator());
    observer.observe(container);
    Object.values(tabRefs.current).forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [updateIndicator]);

  const handleStageClick = (stage: NavStage) => {
    if (isAnalyzing) return;
    if (stage === 'paste') {
      resetToPaste();
    } else if (stage === 'analyze') {
      if (!currentBrief && rawText.trim().length > 0) {
        void analyzeRawText();
      }
    }
  };

  return (
    <header className="no-print sticky top-0 z-30 px-3 pt-3 sm:px-6 sm:pt-4">
      <div
        className={`mx-auto max-w-6xl rounded-2xl border px-4 py-2.5 backdrop-blur-xl transition-colors duration-300 sm:px-5 ${
          isDark
            ? 'border-white/12 bg-[#0c1628]/88 text-slate-100 shadow-[0_12px_36px_-8px_rgba(0,0,0,0.65)]'
            : 'border-slate-200/80 bg-white/92 text-slate-900 shadow-[0_10px_32px_-10px_rgba(15,23,42,0.12)]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 md:flex-nowrap md:gap-4">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={resetToPaste}
            className="order-1 flex items-center gap-2.5 rounded-xl py-0.5 text-left transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#147D5C] to-emerald-700 font-serif text-sm font-bold text-white shadow-[0_4px_12px_rgba(20,125,92,0.35)]">
              B
            </span>
            <span className="font-serif text-lg font-bold tracking-tight">BriefReady</span>
          </button>

          {/* Three-Stage Floating Pill Switcher */}
          <nav
            aria-label="Workflow stages"
            className="order-3 flex w-full justify-center pt-1 md:order-2 md:w-auto md:pt-0"
          >
            <div
              ref={navContainerRef}
              className={`relative inline-flex w-full items-center justify-between rounded-xl border p-1 sm:w-auto sm:justify-start sm:gap-1 ${
                isDark
                  ? 'border-white/8 bg-slate-950/60'
                  : 'border-slate-200/70 bg-slate-100/70'
              }`}
            >
              {/* Animated sliding active indicator */}
              <div
                aria-hidden="true"
                style={{
                  transform: `translateX(${indicator.left}px)`,
                  width: `${indicator.width}px`,
                  opacity: indicator.ready ? 1 : 0,
                }}
                className={`pointer-events-none absolute bottom-1 left-0 top-1 rounded-lg transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isDark
                    ? 'bg-white/14 shadow-[0_2px_8px_rgba(0,0,0,0.35)]'
                    : 'bg-slate-200/90 shadow-[0_1px_4px_rgba(15,23,42,0.08)]'
                }`}
              />

              {STAGES.map((stage) => {
                const isActive = activeStage === stage.id;
                const isClickable =
                  !isAnalyzing &&
                  ((stage.id === 'paste' && Boolean(currentBrief)) ||
                    (stage.id === 'analyze' && !currentBrief && rawText.trim().length > 0));
                const isDisabled =
                  (stage.id === 'review' && !currentBrief) ||
                  (stage.id === 'analyze' && (Boolean(currentBrief) || rawText.trim().length === 0));

                return (
                  <button
                    key={stage.id}
                    ref={(el) => {
                      tabRefs.current[stage.id] = el;
                    }}
                    type="button"
                    aria-current={isActive ? 'step' : undefined}
                    disabled={isDisabled && !isActive}
                    onClick={() => handleStageClick(stage.id)}
                    className={`relative z-10 flex-1 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-center text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] sm:flex-initial sm:px-4 ${
                      isActive
                        ? isDark
                          ? 'font-semibold text-white'
                          : 'font-semibold text-slate-900'
                        : isClickable
                          ? isDark
                            ? 'cursor-pointer text-slate-300 hover:text-white'
                            : 'cursor-pointer text-slate-600 hover:text-slate-900'
                          : isDark
                            ? 'cursor-default text-slate-500'
                            : 'cursor-default text-slate-400'
                    }`}
                  >
                    {stage.label}
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Right Controls */}
          <div className="order-2 flex items-center gap-2 md:order-3">
            {currentBrief && !isAnalyzing && (
              <button
                type="button"
                onClick={resetToPaste}
                className="inline-flex items-center gap-1 rounded-xl bg-[#147D5C] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(20,125,92,0.28)] transition-all duration-200 hover:scale-[1.02] hover:bg-emerald-600 hover:shadow-[0_6px_18px_rgba(20,125,92,0.38)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Brief</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenProjects}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all duration-200 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                isDark
                  ? 'border-white/12 bg-white/6 text-slate-200 hover:border-white/25 hover:bg-white/12'
                  : 'border-slate-200/80 bg-slate-50/80 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
              }`}
              title="Account & projects"
              aria-label="Open account and projects"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Projects</span>
            </button>

            <button
              type="button"
              onClick={onOpenHistory}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all duration-200 hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                isDark
                  ? 'border-white/12 bg-white/6 text-slate-200 hover:border-white/25 hover:bg-white/12'
                  : 'border-slate-200/80 bg-slate-50/80 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
              }`}
              title="Local session history"
              aria-label="Open local session history"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">History</span>
              {history.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                    isDark ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {history.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className={`rounded-xl border p-2 transition-all duration-200 hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
                isDark
                  ? 'border-white/12 bg-white/6 text-amber-300 hover:border-white/25 hover:bg-white/12'
                  : 'border-slate-200/80 bg-slate-50/80 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900'
              }`}
              aria-label="Toggle color theme"
              title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
