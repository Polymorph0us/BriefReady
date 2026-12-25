'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  BriefAnalysis,
  DeliverableItem,
  Priority,
  Provenance,
  QuestionItem,
  RequirementCategory,
  RequirementItem,
  RequirementStatus,
  VagueTermFilter,
} from '@briefready/contracts';
import { findExactQuoteSpan } from '@briefready/core';

const ANALYZE_TIMEOUT_MS = 18_000;
export const HISTORY_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type AnalysisPhase = 'reading' | 'extracting' | 'verifying' | 'finalizing' | null;

interface BriefState {
  rawText: string;
  templateHint: 'auto' | 'ecommerce' | 'saas' | 'marketing';
  vagueTermFilter: VagueTermFilter;
  historyEnabled: boolean;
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
  setHistoryEnabled: (enabled: boolean) => void;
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
    provenance?: Provenance;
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

function pruneExpiredHistory(history: BriefAnalysis[], now = Date.now()): BriefAnalysis[] {
  return history.filter((entry) => {
    const created = Date.parse(entry.createdAt);
    return Number.isFinite(created) && now - created <= HISTORY_TTL_MS;
  });
}

function syncHistory(
  history: BriefAnalysis[],
  updated: BriefAnalysis,
  historyEnabled: boolean
): BriefAnalysis[] {
  if (!historyEnabled) return [];
  const fresh = pruneExpiredHistory(history);
  const exists = fresh.some((h) => h.id === updated.id);
  const next = exists ? fresh.map((h) => (h.id === updated.id ? updated : h)) : [updated, ...fresh];
  return next.slice(0, 15);
}

export const useBriefStore = create<BriefState>()(
  persist(
    (set, get) => ({
      rawText: '',
      templateHint: 'auto',
      vagueTermFilter: 'auto',
      historyEnabled: false,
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
      setHistoryEnabled: (enabled) =>
        set((state) => ({
          historyEnabled: enabled,
          history: enabled
            ? state.currentBrief
              ? syncHistory(state.history, state.currentBrief, true)
              : pruneExpiredHistory(state.history)
            : [],
        })),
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
          const { mergeAndVerifyBrief } = await import('@briefready/core');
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
            history: syncHistory(state.history, brief, state.historyEnabled),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
          };
        }),

      updateItem: (id, patch) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const raw = state.currentBrief.rawText;
          const prevTarget = state.currentBrief.items.find((i) => i.id === id);
          if (!prevTarget) return state;

          const items = state.currentBrief.items.map((item) => {
            if (item.id !== id) return item;
            const merged: RequirementItem = { ...item, ...patch, edited: true };
            const span = merged.quote ? findExactQuoteSpan(raw, merged.quote) : null;
            const titleChanged =
              patch.title !== undefined && patch.title.trim() !== prevTarget.title.trim();
            const titleSupportedInRaw =
              !titleChanged ||
              raw.toLowerCase().includes(merged.title.trim().toLowerCase());
            const hasValidQuote = Boolean(span);

            if (merged.status === 'confirmed' && (!hasValidQuote || !titleSupportedInRaw)) {
              return {
                ...merged,
                status: 'unclear' as RequirementStatus,
                quoteStart: span?.start,
                quoteEnd: span?.end,
                demotedFromConfirmed: true,
                provenance: patch.provenance ?? ('user_note' as Provenance),
                reason:
                  patch.reason ??
                  'Unsupported edit: claim lacks an exact verbatim quote in the original request.',
                question:
                  merged.question ??
                  `Could you confirm whether "${merged.title}" is required in this release?`,
              };
            }

            return {
              ...merged,
              quote: span ? span.exact : merged.quote,
              quoteStart: span?.start,
              quoteEnd: span?.end,
              provenance:
                patch.provenance ??
                (titleChanged && !hasValidQuote ? ('user_note' as Provenance) : item.provenance ?? 'request'),
            };
          });
          const updatedTarget = items.find((i) => i.id === id);

          let deliverables = state.currentBrief.deliverables.map((d) => {
            const matches = d.sourceItemId === id || (prevTarget && d.title === prevTarget.title);
            if (!matches || !updatedTarget) return d;
            return {
              ...d,
              sourceItemId: id,
              title: updatedTarget.title,
              category: updatedTarget.category,
            };
          });
          if (updatedTarget && updatedTarget.status !== 'confirmed') {
            deliverables = deliverables.filter(
              (d) => d.sourceItemId !== id && d.title !== prevTarget.title
            );
          }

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
              } else if (patch.question !== undefined || updatedTarget.demotedFromConfirmed) {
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
            history: syncHistory(state.history, updated, state.historyEnabled),
          };
        }),

      changeItemStatus: (id, nextStatus) =>
        set((state) => {
          if (!state.currentBrief) return state;
          const raw = state.currentBrief.rawText;
          const target = state.currentBrief.items.find((i) => i.id === id);
          if (!target) return state;

          const span = target.quote ? findExactQuoteSpan(raw, target.quote) : null;
          const demoted = nextStatus === 'confirmed' && !span;
          const effectiveStatus: RequirementStatus = demoted ? 'unclear' : nextStatus;

          const items = state.currentBrief.items.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: effectiveStatus,
                  quoteStart: span?.start,
                  quoteEnd: span?.end,
                  edited: true,
                  demotedFromConfirmed: demoted,
                  provenance: demoted ? ('user_note' as Provenance) : item.provenance ?? 'request',
                  reason: demoted
                    ? 'Cannot mark Confirmed without a verbatim quote in the original request.'
                    : item.reason,
                  question: demoted
                    ? item.question ?? `Could you confirm whether "${item.title}" is required?`
                    : item.question,
                }
              : item
          );
          const updatedTarget = items.find((i) => i.id === id)!;

          let deliverables = [...state.currentBrief.deliverables];
          const hasDeliv = deliverables.some((d) => d.sourceItemId === id || d.title === target.title);
          if (effectiveStatus === 'confirmed' && !hasDeliv) {
            const newDeliv: DeliverableItem = {
              id: `deliv-${Date.now()}`,
              sourceItemId: id,
              title: updatedTarget.title,
              category: updatedTarget.category,
              sourceQuote: updatedTarget.quote,
              checked: true,
            };
            deliverables = [...deliverables, newDeliv];
          } else if (effectiveStatus !== 'confirmed') {
            deliverables = deliverables.filter((d) => d.sourceItemId !== id && d.title !== updatedTarget.title);
          }

          let questions = [...state.currentBrief.questions];
          if (effectiveStatus === 'confirmed') {
            questions = questions.filter((q) => q.sourceItemId !== id);
          } else if (updatedTarget.question) {
            const hasQ = questions.some((q) => q.sourceItemId === id);
            if (!hasQ) {
              questions.push({
                id: `q-${Date.now()}`,
                sourceItemId: id,
                question: updatedTarget.question,
                priority: updatedTarget.priority ?? 'medium',
                sourceType: effectiveStatus,
                relatedTerm: updatedTarget.quote ?? updatedTarget.title,
                included: true,
              });
            } else {
              questions = questions.map((q) =>
                q.sourceItemId === id ? { ...q, sourceType: effectiveStatus } : q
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
            history: syncHistory(state.history, updated, state.historyEnabled),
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
            provenance: input.provenance ?? (hasValidQuote ? 'request' : 'user_note'),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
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
            history: syncHistory(state.history, updated, state.historyEnabled),
          };
        }),
    }),
    {
      name: 'briefready-storage-v1',
      partialize: (state) => ({
        history: state.historyEnabled ? pruneExpiredHistory(state.history) : [],
        historyEnabled: state.historyEnabled,
        theme: state.theme,
        vagueTermFilter: state.vagueTermFilter,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<BriefState>;
        const historyEnabled = persisted.historyEnabled ?? currentState.historyEnabled;
        return {
          ...currentState,
          historyEnabled,
          history: historyEnabled
            ? pruneExpiredHistory(persisted.history ?? currentState.history)
            : [],
          theme: persisted.theme ?? currentState.theme,
          vagueTermFilter: persisted.vagueTermFilter ?? currentState.vagueTermFilter,
        };
      },
    }
  )
);
