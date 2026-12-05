'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  BriefAnalysis,
  DeliverableItem,
  Priority,
  QuestionItem,
  RequirementCategory,
  RequirementItem,
  RequirementStatus,
} from '@/lib/brief/schema';

interface BriefState {
  rawText: string;
  templateHint: 'auto' | 'ecommerce' | 'saas' | 'marketing';
  currentBrief: BriefAnalysis | null;
  history: BriefAnalysis[];
  activeHighlightId: string | null;
  activeTab: 'brief' | 'deliverables' | 'questions';
  isAnalyzing: boolean;
  error: string | null;
  theme: 'light' | 'dark';

  setRawText: (text: string) => void;
  setTemplateHint: (hint: 'auto' | 'ecommerce' | 'saas' | 'marketing') => void;
  setActiveHighlightId: (id: string | null) => void;
  setActiveTab: (tab: 'brief' | 'deliverables' | 'questions') => void;
  toggleTheme: () => void;
  analyzeRawText: (overrideText?: string) => Promise<void>;
  resetToPaste: () => void;
  loadFromHistory: (id: string) => void;
  deleteHistoryItem: (id: string) => void;

  updateProjectTitle: (title: string) => void;
  updateItem: (id: string, patch: Partial<RequirementItem>) => void;
  changeItemStatus: (id: string, nextStatus: RequirementStatus) => void;
  addItem: (item: {
    title: string;
    status: RequirementStatus;
    category: RequirementCategory;
    quote?: string;
    reason?: string;
    question?: string;
    priority?: Priority;
  }) => void;
  deleteItem: (id: string) => void;

  toggleDeliverable: (id: string) => void;
  addDeliverable: (title: string, category?: RequirementCategory) => void;
  toggleQuestion: (id: string) => void;
  updateQuestionText: (id: string, question: string) => void;
}

function recomputeStats(brief: BriefAnalysis): BriefAnalysis {
  const confirmedCount = brief.items.filter((i) => i.status === 'confirmed').length;
  const unclearCount = brief.items.filter((i) => i.status === 'unclear').length;
  const missingCount = brief.items.filter((i) => i.status === 'missing').length;
  return {
    ...brief,
    stats: {
      ...brief.stats,
      confirmedCount,
      unclearCount,
      missingCount,
    },
  };
}

function syncHistory(history: BriefAnalysis[], updated: BriefAnalysis): BriefAnalysis[] {
  const exists = history.some((h) => h.id === updated.id);
  const next = exists ? history.map((h) => (h.id === updated.id ? updated : h)) : [updated, ...history];
  return next.slice(0, 15);
}

export const useBriefStore = create<BriefState>()(
  persist(
    (set, get) => ({
      rawText: '',
      templateHint: 'auto',
      currentBrief: null,
      history: [],
      activeHighlightId: null,
      activeTab: 'brief',
      isAnalyzing: false,
      error: null,
      theme: 'light',

      setRawText: (text) => set({ rawText: text, error: null }),
      setTemplateHint: (hint) => set({ templateHint: hint }),
      setActiveHighlightId: (id) => set({ activeHighlightId: id }),
      setActiveTab: (tab) => set({ activeTab: tab }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),

      analyzeRawText: async (overrideText) => {
        const textToAnalyze = (overrideText ?? get().rawText).trim();
        if (overrideText !== undefined) {
          set({ rawText: overrideText });
        }

        if (textToAnalyze.length < 10) {
          set({ error: 'Please paste at least 10 characters of a client request.' });
          return;
        }
        if (textToAnalyze.length > 10000) {
          set({ error: 'Client request exceeds the 10,000 character limit.' });
          return;
        }

        set({ isAnalyzing: true, error: null, activeHighlightId: null });
        try {
          const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rawText: textToAnalyze, templateHint: get().templateHint }),
          });
          const data = await res.json();
          if (!res.ok) {
            set({ isAnalyzing: false, error: data.error ?? 'Failed to analyze request.' });
            return;
          }

          const brief = data as BriefAnalysis;
          set((state) => ({
            isAnalyzing: false,
            currentBrief: brief,
            rawText: brief.rawText,
            activeTab: 'brief',
            history: syncHistory(state.history, brief),
          }));
        } catch {
          set({
            isAnalyzing: false,
            error: 'Network error while reaching /api/analyze. Please try again.',
          });
        }
      },

      resetToPaste: () => set({ currentBrief: null, activeHighlightId: null, error: null }),

      loadFromHistory: (id) => {
        const found = get().history.find((h) => h.id === id);
        if (found) {
          set({
            currentBrief: found,
            rawText: found.rawText,
            activeHighlightId: null,
            activeTab: 'brief',
            error: null,
          });
        }
      },

      deleteHistoryItem: (id) =>
        set((state) => ({
          history: state.history.filter((h) => h.id !== id),
        })),

      updateProjectTitle: (title) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const updated = { ...state.currentBrief, projectTitle: title };
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      updateItem: (id, patch) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const items = state.currentBrief.items.map((item) =>
            item.id === id ? { ...item, ...patch, edited: true } : item
          );
          const updated = recomputeStats({ ...state.currentBrief, items });
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      changeItemStatus: (id, nextStatus) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const target = state.currentBrief.items.find((i) => i.id === id);
          if (!target) return state;

          const items = state.currentBrief.items.map((item) =>
            item.id === id
              ? { ...item, status: nextStatus, edited: true, demotedFromConfirmed: false }
              : item
          );

          let deliverables = [...state.currentBrief.deliverables];
          if (nextStatus === 'confirmed' && !deliverables.some((d) => d.title === target.title)) {
            const newDeliv: DeliverableItem = {
              id: `deliv-${Date.now()}`,
              title: target.title,
              category: target.category,
              sourceQuote: target.quote,
              checked: true,
            };
            deliverables = [...deliverables, newDeliv];
          } else if (nextStatus !== 'confirmed') {
            deliverables = deliverables.filter((d) => d.title !== target.title);
          }

          const updated = recomputeStats({
            ...state.currentBrief,
            items,
            deliverables,
          });
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      addItem: (input) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const raw = state.currentBrief.rawText;
          const exactIdx = input.quote ? raw.indexOf(input.quote) : -1;
          const newItem: RequirementItem = {
            id: `custom-${Date.now()}`,
            title: input.title,
            status: input.status,
            category: input.category,
            quote: input.quote || undefined,
            quoteStart: exactIdx >= 0 ? exactIdx : undefined,
            quoteEnd: exactIdx >= 0 && input.quote ? exactIdx + input.quote.length : undefined,
            reason: input.reason || undefined,
            question: input.question || undefined,
            priority: input.priority ?? 'medium',
            edited: true,
          };

          const items = [...state.currentBrief.items, newItem];
          let deliverables = state.currentBrief.deliverables;
          if (input.status === 'confirmed') {
            deliverables = [
              ...deliverables,
              {
                id: `deliv-${Date.now()}`,
                title: input.title,
                category: input.category,
                sourceQuote: input.quote,
                checked: true,
              },
            ];
          }

          let questions = state.currentBrief.questions;
          if ((input.status === 'unclear' || input.status === 'missing') && input.question) {
            const newQ: QuestionItem = {
              id: `q-${Date.now()}`,
              question: input.question,
              priority: input.priority ?? 'medium',
              sourceType: input.status,
              relatedTerm: input.quote ?? input.title,
              included: true,
            };
            questions = [...questions, newQ];
          }

          const updated = recomputeStats({
            ...state.currentBrief,
            items,
            deliverables,
            questions,
          });
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      deleteItem: (id) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const target = state.currentBrief.items.find((i) => i.id === id);
          const items = state.currentBrief.items.filter((i) => i.id !== id);
          const deliverables = target
            ? state.currentBrief.deliverables.filter((d) => d.title !== target.title)
            : state.currentBrief.deliverables;
          const updated = recomputeStats({
            ...state.currentBrief,
            items,
            deliverables,
          });
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      toggleDeliverable: (id) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const deliverables = state.currentBrief.deliverables.map((d) =>
            d.id === id ? { ...d, checked: !d.checked } : d
          );
          const updated = { ...state.currentBrief, deliverables };
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      addDeliverable: (title, category = 'Feature') =>
        set((state) => {
          if (!state.currentBrief || !title.trim()) return state;
          const deliverables = [
            ...state.currentBrief.deliverables,
            {
              id: `deliv-${Date.now()}`,
              title: title.trim(),
              category,
              checked: true,
            },
          ];
          const updated = { ...state.currentBrief, deliverables };
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      toggleQuestion: (id) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const questions = state.currentBrief.questions.map((q) =>
            q.id === id ? { ...q, included: !q.included } : q
          );
          const updated = { ...state.currentBrief, questions };
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),

      updateQuestionText: (id, question) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const questions = state.currentBrief.questions.map((q) =>
            q.id === id ? { ...q, question } : q
          );
          const updated = { ...state.currentBrief, questions };
          return {
            currentBrief: updated,
            history: syncHistory(state.history, updated),
          };
        }),
    }),
    {
      name: 'briefready-storage-v1',
      partialize: (state) => ({
        history: state.history,
        theme: state.theme,
      }),
    }
  )
);
