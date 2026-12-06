'use client';

import { useState } from 'react';
import { Check, Edit2, Link2, ShieldAlert, Trash2, X } from 'lucide-react';
import { RequirementItem, RequirementStatus } from '@/lib/brief/schema';
import { useBriefStore } from '@/store/useBriefStore';

interface RequirementCardProps {
  item: RequirementItem;
}

export function RequirementCard({ item }: RequirementCardProps) {
  const {
    activeHighlightId,
    setActiveHighlightId,
    updateItem,
    changeItemStatus,
    deleteItem,
    theme,
  } = useBriefStore();

  const [isEditing, setIsEditing] = useState(false);
  const [draftStatus, setDraftStatus] = useState<RequirementStatus>(item.status);
  const [title, setTitle] = useState(item.title);
  const [reason, setReason] = useState(item.reason ?? '');
  const [question, setQuestion] = useState(item.question ?? '');

  const isDark = theme === 'dark';
  const isHighlighted = activeHighlightId === item.id;
  const hasSpan = typeof item.quoteStart === 'number' && typeof item.quoteEnd === 'number';

  const statusStyles: Record<RequirementStatus, { badge: string; border: string; label: string }> = {
    confirmed: {
      badge: 'bg-[#147D5C] text-white',
      border: isHighlighted
        ? 'border-[#147D5C] ring-2 ring-[#147D5C]/30'
        : isDark
          ? 'border-slate-800 hover:border-emerald-800'
          : 'border-slate-200 hover:border-emerald-300',
      label: 'Confirmed',
    },
    unclear: {
      badge: 'bg-[#E39E2B] text-white',
      border: isHighlighted
        ? 'border-[#E39E2B] ring-2 ring-[#E39E2B]/30'
        : isDark
          ? 'border-slate-800 hover:border-amber-800'
          : 'border-slate-200 hover:border-amber-300',
      label: 'Unclear',
    },
    missing: {
      badge: 'bg-[#D13B47] text-white',
      border: isDark
        ? 'border-slate-800 hover:border-rose-800'
        : 'border-slate-200 hover:border-rose-300',
      label: 'Missing (TBC)',
    },
  };

  const style = statusStyles[item.status];

  const handleSave = () => {
    if (!title.trim()) return;
    if (draftStatus !== item.status) {
      changeItemStatus(item.id, draftStatus);
    }
    updateItem(item.id, {
      title: title.trim(),
      reason: reason.trim() || undefined,
      question: question.trim() || undefined,
    });
    setIsEditing(false);
  };

  return (
    <div
      onClick={() => {
        if (hasSpan && !isEditing) {
          setActiveHighlightId(isHighlighted ? null : item.id);
        }
      }}
      className={`rounded-xl border p-3.5 transition ${style.border} ${
        hasSpan && !isEditing ? 'cursor-pointer' : ''
      } ${isDark ? 'bg-slate-900' : 'bg-white'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.badge}`}>
            {style.label}
          </span>
          <span
            className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
              isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {item.category}
          </span>
          {item.demotedFromConfirmed && (
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-3 w-3" />
              Auto-demoted (no verbatim quote)
            </span>
          )}
          {item.edited && (
            <span className="text-[10px] font-medium text-slate-400">(edited)</span>
          )}
        </div>

        <div className="no-print flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              setDraftStatus(item.status);
              setTitle(item.title);
              setReason(item.reason ?? '');
              setQuestion(item.question ?? '');
              setIsEditing((v) => !v);
            }}
            className={`rounded p-1 text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200`}
            title="Edit item"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteItem(item.id)}
            className="rounded p-1 text-slate-400 transition hover:text-rose-500"
            title="Remove item"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isEditing ? (
        <div className="mt-3 space-y-2.5" onClick={(e) => e.stopPropagation()}>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={`w-full rounded-lg border px-2.5 py-1.5 text-sm outline-none ${
                isDark ? 'border-slate-700 bg-slate-950 text-white' : 'border-slate-300 bg-white'
              }`}
            />
          </div>
          {draftStatus !== 'confirmed' && (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  Why it needs definition / TBC note
                </label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none ${
                    isDark ? 'border-slate-700 bg-slate-950 text-white' : 'border-slate-300 bg-white'
                  }`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  Client follow-up question
                </label>
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none ${
                    isDark ? 'border-slate-700 bg-slate-950 text-white' : 'border-slate-300 bg-white'
                  }`}
                />
              </div>
            </>
          )}
          <div className="flex items-center justify-between pt-1">
            <select
              value={draftStatus}
              onChange={(e) => setDraftStatus(e.target.value as RequirementStatus)}
              className={`rounded-lg border px-2 py-1 text-xs ${
                isDark ? 'border-slate-700 bg-slate-950 text-slate-200' : 'border-slate-300 bg-slate-50'
              }`}
            >
              <option value="confirmed">Move to Confirmed</option>
              <option value="unclear">Move to Unclear</option>
              <option value="missing">Move to Missing (TBC)</option>
            </select>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700"
              >
                <X className="h-3 w-3" /> Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1 rounded-lg bg-[#147D5C] px-2.5 py-1 text-xs font-semibold text-white"
              >
                <Check className="h-3 w-3" /> Save
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <div className="text-sm font-semibold leading-snug">{item.title}</div>

          {item.quote && (
            <div
              className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs ${
                item.status === 'confirmed'
                  ? isDark
                    ? 'bg-emerald-950/60 text-emerald-300'
                    : 'bg-emerald-50 text-emerald-900'
                  : isDark
                    ? 'bg-amber-950/60 text-amber-300'
                    : 'bg-amber-50 text-amber-900'
              }`}
            >
              {hasSpan && <Link2 className="h-3 w-3 shrink-0 opacity-70" />}
              <span className="italic">&ldquo;{item.quote}&rdquo;</span>
            </div>
          )}

          {item.reason && (
            <p className={`mt-2 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {item.reason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
