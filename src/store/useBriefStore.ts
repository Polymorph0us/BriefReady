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
  VagueTermFilter,
} from '@/lib/brief/schema';

const ANALYZE_TIMEOUT_MS = 18_000;

export type AnalysisPhase = 'reading' | 'extracting' | 'verifying' | 'finalizing' | null;

interface BriefState {
  rawText: string;
  templateHint: 'auto' | 'ecommerce' | 'saas' | 'marketing';
  vagueTermFilter: VagueTermFilter;
  currentBrief: BriefAnalysis | null;
  history: BriefAnalysis[];
  activeHighlightId: string | null;
  hoveredHighlightId: string | null;
  activeTab: 'brief' | 'deliverables' | 'questions';
  isAnalyzing: boolean;
  analysisPhase: AnalysisPhase;
  error: string | null;
  theme: 'light' | 'dark';

  setRawText: (text: string) => void;
  setTemplateHint: (hint: 'auto' | 'ecommerce' | 'saas' | 'marketing') => void;
  setVagueTermFilter: (filter: VagueTermFilter) => void;
  setActiveHighlightId: (id: string | null) => void;
  setHoveredHighlightId: (id: string | null) => void;
  setActiveTab: (tab: 'brief' | 'deliverables' | 'questions') => void;
  toggleTheme: () => void;
  analyzeRawText: (overrideText?: string) => Promise<void>;
  resetToPaste: () => void;
  loadFromHistory: (id: string) => void;
  deleteHistoryItem: (id: string) => void;
  clearHistory: () => void;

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
      vagueTermFilter: 'auto',
      currentBrief: null,
      history: [],
      activeHighlightId: null,
      hoveredHighlightId: null,
      activeTab: 'brief',
      isAnalyzing: false,
      analysisPhase: null,
      error: null,
      theme: 'light',

      setRawText: (text) => set({ rawText: text, error: null }),
      setTemplateHint: (hint) => set({ templateHint: hint }),
      setVagueTermFilter: (filter) => set({ vagueTermFilter: filter }),
      setActiveHighlightId: (id) => set({ activeHighlightId: id }),
      setHoveredHighlightId: (id) => set({ hoveredHighlightId: id }),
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

        set({
          isAnalyzing: true,
          analysisPhase: 'reading',
          error: null,
          activeHighlightId: null,
          hoveredHighlightId: null,
        });
        const templateHint = get().templateHint;
        const configuredVagueTermFilter = get().vagueTermFilter;
        const vagueTermFilter =
          configuredVagueTermFilter === 'auto' ? templateHint : configuredVagueTermFilter;
        const makeLocalBrief = async (warning: string) => {
          const { mergeAndVerifyBrief } = await import('@/lib/brief/mergeAndVerify');
          return mergeAndVerifyBrief({
            rawText: textToAnalyze,
            templateHint,
            vagueTermFilter,
            warnings: [warning],
          });
        };
        const saveBrief = (brief: BriefAnalysis) =>
          set((state) => ({
            isAnalyzing: false,
            analysisPhase: null,
            currentBrief: brief,
            rawText: brief.rawText,
            activeTab: 'brief',
            history: syncHistory(state.history, brief),
          }));
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          const controller = new AbortController();
          timeoutId = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);
          set({ analysisPhase: 'extracting' });
          const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rawText: textToAnalyze, templateHint, vagueTermFilter }),
            signal: controller.signal,
          });
          if (!res.ok) {
            if (res.status >= 500) {
              set({ analysisPhase: 'verifying' });
              const localBrief = await makeLocalBrief('API unavailable; analyzed in local mode.');
              set({ analysisPhase: 'finalizing' });
              saveBrief(localBrief);
              return;
            }
            let error = 'Failed to analyze request.';
            try {
              const data = await res.json();
              error = data.error ?? error;
            } catch {
              // Keep the status error when the server does not return JSON.
            }
            set({ isAnalyzing: false, analysisPhase: null, error });
            return;
          }

          set({ analysisPhase: 'verifying' });
          const data = await res.json();
          const brief = data as BriefAnalysis;
          set({ analysisPhase: 'finalizing' });
          saveBrief(brief);
        } catch {
          try {
            set({ analysisPhase: 'verifying' });
            const localBrief = await makeLocalBrief('API timed out or was unreachable; analyzed in local mode.');
            set({ analysisPhase: 'finalizing' });
            saveBrief(localBrief);
          } catch {
            set({
              isAnalyzing: false,
              analysisPhase: null,
              error: 'Unable to analyze the request locally. Please try again.',
            });
          }
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      },

      resetToPaste: () =>
        set({
          currentBrief: null,
          activeHighlightId: null,
          hoveredHighlightId: null,
          analysisPhase: null,
          error: null,
        }),

      loadFromHistory: (id) => {
        const found = get().history.find((h) => h.id === id);
        if (found) {
          set({
            currentBrief: found,
            rawText: found.rawText,
            activeHighlightId: null,
            hoveredHighlightId: null,
            activeTab: 'brief',
            error: null,
          });
        }
      },

      deleteHistoryItem: (id) =>
        set((state) => ({
          history: state.history.filter((h) => h.id !== id),
        })),

      clearHistory: () => set({ history: [] }),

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
          const prevTarget = state.currentBrief.items.find((i) => i.id === id);
          const items = state.currentBrief.items.map((item) =>
            item.id === id ? { ...item, ...patch, edited: true } : item
          );
          const updatedTarget = items.find((i) => i.id === id);

          const deliverables = state.currentBrief.deliverables.map((d) => {
            const matches = d.sourceItemId === id || (prevTarget && d.title === prevTarget.title);
            if (!matches || !updatedTarget) return d;
            return {
              ...d,
              sourceItemId: id,
              title: updatedTarget.title,
              category: updatedTarget.category,
            };
          });

          let questions = state.currentBrief.questions;
          if (updatedTarget && updatedTarget.status !== 'confirmed') {
            const hasLinkedQ = questions.some((q) => q.sourceItemId === id);
            if (updatedTarget.question) {
              if (hasLinkedQ) {
                questions = questions.map((q) =>
                  q.sourceItemId === id
                    ? { ...q, question: updatedTarget.question!, sourceType: updatedTarget.status as 'unclear' | 'missing' }
                    : q
                );
              } else if (patch.question !== undefined) {
                questions = [
                  ...questions,
                  {
                    id: `q-${Date.now()}`,
                    sourceItemId: id,
                    question: updatedTarget.question,
                    priority: updatedTarget.priority ?? 'medium',
                    sourceType: updatedTarget.status as 'unclear' | 'missing',
                    relatedTerm: updatedTarget.quote ?? updatedTarget.title,
                    included: true,
                  },
                ];
              }
            } else if (hasLinkedQ) {
              questions = questions.filter((q) => q.sourceItemId !== id);
            }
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
          const hasDeliv = deliverables.some((d) => d.sourceItemId === id || d.title === target.title);
          if (nextStatus === 'confirmed' && !hasDeliv) {
            const newDeliv: DeliverableItem = {
              id: `deliv-${Date.now()}`,
              sourceItemId: id,
              title: target.title,
              category: target.category,
              sourceQuote: target.quote,
              checked: true,
            };
            deliverables = [...deliverables, newDeliv];
          } else if (nextStatus !== 'confirmed') {
            deliverables = deliverables.filter((d) => d.sourceItemId !== id && d.title !== target.title);
          }

          let questions = [...state.currentBrief.questions];
          if (nextStatus === 'confirmed') {
            questions = questions.filter((q) => q.sourceItemId !== id);
          } else if (target.question) {
            const hasQ = questions.some((q) => q.sourceItemId === id);
            if (!hasQ) {
              questions.push({
                id: `q-${Date.now()}`,
                sourceItemId: id,
                question: target.question,
                priority: target.priority ?? 'medium',
                sourceType: nextStatus,
                relatedTerm: target.quote ?? target.title,
                included: true,
              });
            } else {
              questions = questions.map((q) =>
                q.sourceItemId === id ? { ...q, sourceType: nextStatus } : q
              );
            }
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

      addItem: (input) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const raw = state.currentBrief.rawText;
          const exactIdx = input.quote ? raw.indexOf(input.quote) : -1;
          const hasValidQuote = exactIdx >= 0 && Boolean(input.quote);
          const demoted = input.status === 'confirmed' && !hasValidQuote;
          const effectiveStatus: RequirementStatus = demoted ? 'unclear' : input.status;
          const newId = `custom-${Date.now()}`;

          const newItem: RequirementItem = {
            id: newId,
            title: input.title,
            status: effectiveStatus,
            category: input.category,
            quote: input.quote || undefined,
            quoteStart: hasValidQuote ? exactIdx : undefined,
            quoteEnd: hasValidQuote && input.quote ? exactIdx + input.quote.length : undefined,
            reason:
              input.reason ||
              (demoted
                ? 'Demoted from Confirmed: quote did not match the original client text verbatim.'
                : undefined),
            question:
              input.question ||
              (demoted
                ? `Could you confirm whether "${input.title}" is required in this release?`
                : undefined),
            priority: input.priority ?? (demoted ? 'high' : 'medium'),
            edited: true,
            demotedFromConfirmed: demoted || undefined,
          };

          const items = [...state.currentBrief.items, newItem];
          let deliverables = state.currentBrief.deliverables;
          if (effectiveStatus === 'confirmed') {
            deliverables = [
              ...deliverables,
              {
                id: `deliv-${Date.now()}`,
                sourceItemId: newId,
                title: input.title,
                category: input.category,
                sourceQuote: input.quote,
                checked: true,
              },
            ];
          }

          let questions = state.currentBrief.questions;
          if ((effectiveStatus === 'unclear' || effectiveStatus === 'missing') && newItem.question) {
            const newQ: QuestionItem = {
              id: `q-${Date.now()}`,
              sourceItemId: newId,
              question: newItem.question,
              priority: newItem.priority ?? 'medium',
              sourceType: effectiveStatus,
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
          const deliverables = state.currentBrief.deliverables.filter(
            (d) => d.sourceItemId !== id && (!target || d.title !== target.title)
          );
          const questions = state.currentBrief.questions.filter((q) => q.sourceItemId !== id);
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
        vagueTermFilter: state.vagueTermFilter,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<BriefState>;
        return {
          ...currentState,
          history: persisted.history ?? currentState.history,
          theme: persisted.theme ?? currentState.theme,
          vagueTermFilter: persisted.vagueTermFilter ?? currentState.vagueTermFilter,
        };
      },
    }
  )
);
