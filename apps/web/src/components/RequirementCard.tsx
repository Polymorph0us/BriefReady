'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit2,
  Link2,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { RequirementItem, RequirementStatus } from '@briefready/contracts';
import { useBriefStore } from '@/store/useBriefStore';

interface RequirementCardProps {
  item: RequirementItem;
}

export function RequirementCard({ item }: RequirementCardProps) {
  const {
    activeHighlightId,
    hoveredHighlightId,
    setActiveHighlightId,
    setHoveredHighlightId,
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
  const cardRef = useRef<HTMLDivElement | null>(null);

  const isDark = theme === 'dark';
  const isSelected = activeHighlightId === item.id;
  const isHoveredFromSource = hoveredHighlightId === item.id;
  const isEmphasized = isSelected || isHoveredFromSource;
  const hasSpan = typeof item.quoteStart === 'number' && typeof item.quoteEnd === 'number';

  useEffect(() => {
    if (isSelected && cardRef.current) {
      cardRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [isSelected]);

  const statusConfig: Record<
    RequirementStatus,
    {
      label: string;
      icon: typeof CheckCircle2;
      badge: string;
      surface: string;
      quoteSurface: string;
    }
  > = {
    confirmed: {
      label: 'Confirmed',
      icon: CheckCircle2,
      badge: isDark
        ? 'border-emerald-400/35 bg-emerald-500/20 text-emerald-200'
        : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-800',
      surface: isSelected
        ? isDark
          ? 'border-emerald-400/75 bg-emerald-950/60 ring-2 ring-emerald-400/40 shadow-[0_0_24px_rgba(16,185,129,0.28)]'
          : 'border-[#147D5C] bg-white/95 ring-2 ring-[#147D5C]/30 shadow-[0_10px_28px_-6px_rgba(20,125,92,0.26)]'
        : isHoveredFromSource
          ? isDark
            ? 'border-emerald-400/60 bg-emerald-950/45 shadow-[0_0_20px_rgba(16,185,129,0.22)] scale-[1.01]'
            : 'border-emerald-500/60 bg-white/90 shadow-[0_8px_22px_-6px_rgba(20,125,92,0.2)] scale-[1.01]'
          : isDark
            ? 'border-emerald-500/20 bg-slate-900/55 hover:border-emerald-400/45 hover:bg-slate-900/75 hover:shadow-[0_6px_20px_-6px_rgba(16,185,129,0.18)]'
            : 'border-emerald-500/20 bg-white/75 hover:border-emerald-500/45 hover:bg-white/95 hover:shadow-[0_6px_20px_-6px_rgba(20,125,92,0.16)]',
      quoteSurface: isDark
        ? 'border-emerald-500/25 bg-emerald-950/55 text-emerald-200'
        : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-900',
    },
    unclear: {
      label: 'Unclear',
      icon: AlertTriangle,
      badge: isDark
        ? 'border-amber-400/35 bg-amber-500/20 text-amber-200'
        : 'border-amber-500/35 bg-amber-500/15 text-amber-800',
      surface: isSelected
        ? isDark
          ? 'border-amber-400/75 bg-amber-950/55 ring-2 ring-amber-400/40 shadow-[0_0_24px_rgba(245,158,11,0.26)]'
          : 'border-[#E39E2B] bg-white/95 ring-2 ring-[#E39E2B]/35 shadow-[0_10px_28px_-6px_rgba(227,158,43,0.26)]'
        : isHoveredFromSource
          ? isDark
            ? 'border-amber-400/60 bg-amber-950/45 shadow-[0_0_20px_rgba(245,158,11,0.2)] scale-[1.01]'
            : 'border-amber-500/60 bg-white/90 shadow-[0_8px_22px_-6px_rgba(227,158,43,0.2)] scale-[1.01]'
          : isDark
            ? 'border-amber-500/20 bg-slate-900/55 hover:border-amber-400/45 hover:bg-slate-900/75 hover:shadow-[0_6px_20px_-6px_rgba(245,158,11,0.16)]'
            : 'border-amber-500/20 bg-white/75 hover:border-amber-500/45 hover:bg-white/95 hover:shadow-[0_6px_20px_-6px_rgba(227,158,43,0.16)]',
      quoteSurface: isDark
        ? 'border-amber-500/25 bg-amber-950/55 text-amber-200'
        : 'border-amber-500/25 bg-amber-500/10 text-amber-950',
    },
    missing: {
      label: 'Missing (TBC)',
      icon: XCircle,
      badge: isDark
        ? 'border-rose-400/35 bg-rose-500/20 text-rose-200'
        : 'border-rose-500/30 bg-rose-500/15 text-[#D13B47]',
      surface: isSelected
        ? isDark
          ? 'border-rose-400/75 bg-rose-950/55 ring-2 ring-rose-400/40 shadow-[0_0_24px_rgba(244,63,94,0.26)]'
          : 'border-[#D13B47] bg-white/95 ring-2 ring-[#D13B47]/30 shadow-[0_10px_28px_-6px_rgba(209,59,71,0.24)]'
        : isDark
          ? 'border-rose-500/20 bg-slate-900/55 hover:border-rose-400/45 hover:bg-slate-900/75 hover:shadow-[0_6px_20px_-6px_rgba(244,63,94,0.16)]'
          : 'border-rose-500/20 bg-white/75 hover:border-rose-500/45 hover:bg-white/95 hover:shadow-[0_6px_20px_-6px_rgba(209,59,71,0.15)]',
      quoteSurface: isDark
        ? 'border-rose-500/25 bg-rose-950/55 text-rose-200'
        : 'border-rose-500/20 bg-rose-500/10 text-rose-900',
    },
  };

  const cfg = statusConfig[item.status];
  const StatusIcon = cfg.icon;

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

  const toggleSelection = () => {
    if (isEditing) return;
    setActiveHighlightId(isSelected ? null : item.id);
  };

  return (
    <div
      ref={cardRef}
      role={isEditing ? undefined : 'button'}
      tabIndex={isEditing ? undefined : 0}
      aria-pressed={isEditing ? undefined : isSelected}
      onClick={toggleSelection}
      onMouseEnter={() => {
        if (hasSpan && !isEditing) {
          setHoveredHighlightId(item.id);
        }
      }}
      onMouseLeave={() => {
        if (hoveredHighlightId === item.id) {
          setHoveredHighlightId(null);
        }
      }}
      onKeyDown={(e) => {
        if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          toggleSelection();
        }
      }}
      className={`rounded-2xl border p-3.5 backdrop-blur-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
        !isEditing ? 'cursor-pointer' : ''
      } ${cfg.surface}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.badge}`}
          >
            <StatusIcon className="h-3 w-3" aria-hidden="true" />
            <span>{cfg.label}</span>
          </span>

          <span
            className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
              isDark
                ? 'border-white/10 bg-white/[0.06] text-slate-300'
                : 'border-slate-200/80 bg-slate-100/75 text-slate-600'
            }`}
          >
            {item.category}
          </span>

          {(() => {
            const provenance = item.provenance ?? (hasSpan ? 'request' : 'user_note');
            const label =
              provenance === 'client_reply'
                ? 'Client Reply'
                : provenance === 'user_note'
                  ? 'User Note'
                  : 'Request';
            const style =
              provenance === 'user_note'
                ? isDark
                  ? 'border-sky-400/30 bg-sky-500/15 text-sky-200'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-800'
                : provenance === 'client_reply'
                  ? isDark
                    ? 'border-violet-400/30 bg-violet-500/15 text-violet-200'
                    : 'border-violet-500/30 bg-violet-500/10 text-violet-800'
                  : isDark
                    ? 'border-white/10 bg-white/[0.04] text-slate-400'
                    : 'border-slate-200/70 bg-white/60 text-slate-500';
            return (
              <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium ${style}`}>
                {label}
              </span>
            );
          })()}

          {item.demotedFromConfirmed && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/12 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-300">
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              Auto-demoted (no verbatim quote)
            </span>
          )}

          {item.edited && (
            <span className="text-[10px] font-medium text-slate-400">(edited)</span>
          )}

          {isEmphasized && hasSpan && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#147D5C]/12 px-2 py-0.5 text-[10px] font-semibold text-[#147D5C] dark:bg-emerald-500/20 dark:text-emerald-300">
              <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
              Linked in source
            </span>
          )}
        </div>

        <div
          className="no-print flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setDraftStatus(item.status);
              setTitle(item.title);
              setReason(item.reason ?? '');
              setQuestion(item.question ?? '');
              setIsEditing((v) => !v);
            }}
            className={`rounded-lg p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147D5C] ${
              isDark
                ? 'text-slate-400 hover:bg-white/10 hover:text-slate-100'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-800'
            }`}
            title="Edit item"
            aria-label={`Edit ${item.title}`}
          >
            <Edit2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteItem(item.id)}
            className={`rounded-lg p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
              isDark
                ? 'text-slate-400 hover:bg-rose-500/15 hover:text-rose-400'
                : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
            }`}
            title="Remove item"
            aria-label={`Remove ${item.title}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isEditing ? (
        <div
          className="mt-3 space-y-2.5"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Title
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={`w-full rounded-xl border px-3 py-1.5 text-sm outline-none focus:ring-2 ${
                isDark
                  ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                  : 'border-slate-300 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
              }`}
            />
          </div>
          {draftStatus !== 'confirmed' && (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Why it needs definition / TBC note
                </label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-1.5 text-xs outline-none focus:ring-2 ${
                    isDark
                      ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                      : 'border-slate-300 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
                  }`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Client follow-up question
                </label>
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-1.5 text-xs outline-none focus:ring-2 ${
                    isDark
                      ? 'border-white/15 bg-slate-950/75 text-white focus:border-emerald-400 focus:ring-emerald-500/20'
                      : 'border-slate-300 bg-white/90 focus:border-[#147D5C] focus:ring-[#147D5C]/20'
                  }`}
                />
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <select
              value={draftStatus}
              onChange={(e) => setDraftStatus(e.target.value as RequirementStatus)}
              aria-label="Requirement status"
              className={`rounded-xl border px-2.5 py-1.5 text-xs outline-none ${
                isDark
                  ? 'border-white/15 bg-slate-950/80 text-slate-200'
                  : 'border-slate-300 bg-white/90 text-slate-800'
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
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  isDark
                    ? 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <X className="h-3 w-3" /> Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1 rounded-xl bg-[#147D5C] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-600"
              >
                <Check className="h-3 w-3" /> Save
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2.5">
          <div
            className={`text-sm font-semibold leading-snug ${
              isDark ? 'text-slate-100' : 'text-slate-900'
            }`}
          >
            {item.title}
          </div>

          {item.quote && (
            <div
              className={`mt-2 inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs ${cfg.quoteSurface}`}
            >
              {hasSpan && <Link2 className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />}
              <span className="italic">&ldquo;{item.quote}&rdquo;</span>
            </div>
          )}

          {item.reason && (
            <p
              className={`mt-2 text-xs leading-relaxed ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {item.reason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
