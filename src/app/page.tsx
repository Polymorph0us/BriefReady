'use client';

import { useState, useSyncExternalStore } from 'react';
import { DualViewWorkspace } from '@/components/DualViewWorkspace';
import { Header } from '@/components/Header';
import { HistoryDrawer } from '@/components/HistoryDrawer';
import { PasteCanvas } from '@/components/PasteCanvas';
import { useBriefStore } from '@/store/useBriefStore';

const emptySubscribe = () => () => {};

export default function HomePage() {
  const { currentBrief, theme } = useBriefStore();
  const [historyOpen, setHistoryOpen] = useState(false);
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted && theme === 'dark';

  return (
    <div
      className={`min-h-screen transition-colors ${
        isDark ? 'dark bg-slate-950 text-slate-100' : 'bg-[#F6F8F7] text-slate-900'
      }`}
    >
      <Header onOpenHistory={() => setHistoryOpen(true)} />

      <main className="pb-16">
        {mounted && currentBrief ? <DualViewWorkspace /> : <PasteCanvas />}
      </main>

      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </div>
  );
}
