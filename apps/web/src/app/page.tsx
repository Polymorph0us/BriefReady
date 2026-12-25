'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { AnalyzingView } from '@/components/AnalyzingView';
import { DualViewWorkspace } from '@/components/DualViewWorkspace';
import { Header } from '@/components/Header';
import { HistoryDrawer } from '@/components/HistoryDrawer';
import { PasteCanvas } from '@/components/PasteCanvas';
import { ProjectsPanel } from '@/components/ProjectsPanel';
import { useBriefStore } from '@/store/useBriefStore';

const emptySubscribe = () => () => {};

export default function HomePage() {
  const { currentBrief, isAnalyzing, theme } = useBriefStore();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted && theme === 'dark';
  const stage = mounted && isAnalyzing ? 'analyze' : mounted && currentBrief ? 'review' : 'paste';

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [stage]);

  return (
    <div
      className={`relative min-h-screen overflow-x-clip transition-colors duration-300 ${
        isDark
          ? 'dark bg-[#060d1a] text-slate-100'
          : 'bg-[#eef4f1] text-slate-900'
      }`}
    >
      {/* Layer 1: Atmospheric Ambient Gradient Mesh behind Glass Surfaces */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        {isDark ? (
          <>
            <div className="absolute -left-32 -top-28 h-[520px] w-[520px] rounded-full bg-emerald-900/25 blur-[130px]" />
            <div className="absolute right-[-10%] top-[12%] h-[480px] w-[480px] rounded-full bg-teal-950/45 blur-[130px]" />
            <div className="absolute bottom-[-12%] left-[22%] h-[460px] w-[540px] rounded-full bg-indigo-950/35 blur-[140px]" />
          </>
        ) : (
          <>
            <div className="absolute -left-24 -top-24 h-[500px] w-[500px] rounded-full bg-emerald-300/25 blur-[120px]" />
            <div className="absolute right-[-8%] top-[10%] h-[460px] w-[460px] rounded-full bg-teal-200/35 blur-[120px]" />
            <div className="absolute bottom-[-10%] left-[24%] h-[440px] w-[520px] rounded-full bg-amber-100/45 blur-[130px]" />
          </>
        )}
      </div>

      <div className="relative z-10">
        <Header
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenProjects={() => setProjectsOpen(true)}
        />

        <main className="pb-16 pt-2">
          {stage === 'analyze' ? (
            <AnalyzingView />
          ) : stage === 'review' ? (
            <DualViewWorkspace />
          ) : (
            <PasteCanvas />
          )}
        </main>
      </div>

      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <ProjectsPanel open={projectsOpen} onClose={() => setProjectsOpen(false)} />
    </div>
  );
}
