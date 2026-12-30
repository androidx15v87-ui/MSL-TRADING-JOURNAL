import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { motion } from 'motion/react';
import { NoxIcon } from './NoxIcon';
import {
  formatDate,
  formatTime,
  formatTradePnL,
  formatTradeRisk,
  getUnitShortLabel,
} from '../lib/calculations';
import type { CustomField, JournalSettings, Trade } from '../types/journal';

interface TradeDetailModalProps {
  trade: Trade | null;
  fields: CustomField[];
  settings?: JournalSettings;
  positionLabel?: string;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onAskJarvisAudit?: (trade: Trade) => void;
  onClose: () => void;
  onEdit: (trade: Trade) => void;
  onDuplicate: (trade: Trade) => void;
  onDelete: (trade: Trade) => void;
}

export const TradeDetailModal: React.FC<TradeDetailModalProps> = ({
  trade,
  fields,
  settings,
  positionLabel,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onAskJarvisAudit,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
}) => {
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  useEffect(() => {
    if (!trade || lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && hasPrev && onPrev) onPrev();
      else if (e.key === 'ArrowRight' && hasNext && onNext) onNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trade, lightboxImage, hasPrev, hasNext, onPrev, onNext, onClose]);

  if (!trade) return null;

  const outcomeColor =
    trade.result === 'Win'
      ? 'text-[var(--j-success)]'
      : trade.result === 'Loss'
      ? 'text-[var(--j-error)]'
      : trade.result === 'Missed'
      ? 'text-[var(--j-warning)]'
      : 'text-[var(--j-text-secondary)]';

  const customEntries = Object.entries(trade.custom || {}).filter(([, val]) => {
    if (typeof val === 'object' && val !== null) {
      return Boolean(val.text || val.number);
    }
    return Boolean(val);
  });

  const getFieldName = (id: string) => {
    return fields.find((f) => f.id === id)?.name || id;
  };

  const tradeTags = Array.isArray(trade.tags) ? trade.tags.filter(Boolean) : [];
  const pnlDisplay = formatTradePnL(trade, settings?.defaultPnlUnit, settings?.currency);
  const riskDisplay = formatTradeRisk(trade, settings?.defaultRiskUnit, settings?.currency);
  const riskLabel = getUnitShortLabel(
    trade.riskUnit || settings?.defaultRiskUnit || 'r',
    trade.currency || settings?.currency
  );

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-md sm:p-4"
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="trade-detail-title"
          initial={{ opacity: 0, y: 22, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="w-full sm:max-w-xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl glass-modal overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile Handle */}
          <div className="sm:hidden pt-2.5 pb-0.5 flex justify-center shrink-0" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-[var(--j-border-strong)]" />
          </div>

          <div className="flex items-start justify-between gap-3 px-5 py-3.5 border-b border-[var(--j-border)]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[var(--j-text-muted)]">
                <Calendar className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">
                  {formatDate(trade.date)} {formatTime(trade.date)}
                </span>
                {positionLabel && (
                  <span className="font-mono text-[11px] text-[var(--j-text-muted)]">
                    · {positionLabel}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <h2
                  id="trade-detail-title"
                  className="text-xl font-extrabold text-[var(--j-text)]"
                >
                  {trade.pair}
                </h2>
                <span className={`font-mono text-lg font-bold tabular-nums ${outcomeColor}`}>
                  {pnlDisplay}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--j-text-secondary)]">
                {trade.direction} · {trade.setup} · {trade.session} ·{' '}
                {trade.result === 'Missed' ? 'Missed setup' : trade.result}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {(onPrev || onNext) && (
                <>
                  <button
                    type="button"
                    onClick={onPrev}
                    disabled={!hasPrev}
                    aria-label="Previous trade"
                    className="h-9 w-9 flex items-center justify-center rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] text-[var(--j-text)] disabled:opacity-30 hover:border-[var(--j-border-strong)] transition"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    disabled={!hasNext}
                    aria-label="Next trade"
                    className="h-9 w-9 flex items-center justify-center rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] text-[var(--j-text)] disabled:opacity-30 hover:border-[var(--j-border-strong)] transition"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close trade detail"
                className="h-9 w-9 flex items-center justify-center rounded-xl text-[var(--j-text-muted)] hover:bg-[var(--j-surface)] hover:text-[var(--j-text)] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-3.5">
              <div>
                <p className="text-[11px] text-[var(--j-text-muted)]">Outcome</p>
                <p className={`mt-0.5 text-sm font-bold ${outcomeColor}`}>{trade.result}</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--j-text-muted)]">Risk ({riskLabel})</p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--j-text)]">
                  {riskDisplay}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--j-text-muted)]">Model</p>
                <p className="mt-0.5 text-sm font-medium text-[var(--j-text)] truncate">
                  {trade.model || '—'}
                </p>
              </div>
            </div>

            {typeof trade.checklistTotal === 'number' && trade.checklistTotal > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-[var(--j-text-secondary)]">
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      (trade.checklistScore ?? 0) / trade.checklistTotal >= 0.8
                        ? 'text-[var(--j-success)]'
                        : 'text-[var(--j-warning)]'
                    }`}
                  />
                  <span>MSL checklist adherence</span>
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    (trade.checklistScore ?? 0) / trade.checklistTotal >= 0.8
                      ? 'text-[var(--j-success)]'
                      : 'text-[var(--j-warning)]'
                  }`}
                >
                  {trade.checklistScore ?? 0}/{trade.checklistTotal} (
                  {Math.round(((trade.checklistScore ?? 0) / trade.checklistTotal) * 100)}%)
                </span>
              </div>
            )}

            {onAskJarvisAudit && (
              <button
                type="button"
                onClick={() => onAskJarvisAudit(trade)}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--j-accent-border)] bg-[var(--j-accent-soft)] px-4 text-xs sm:text-sm font-semibold text-[var(--j-text)] hover:opacity-90 transition"
              >
                <NoxIcon className="w-4 h-4" />
                <span>Ask N.O.X to audit this trade</span>
              </button>
            )}

            {tradeTags.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[11px] font-semibold tracking-wider text-[var(--j-text-muted)] uppercase">
                  Labels
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {tradeTags.map((tg) => (
                    <span
                      key={tg}
                      className="rounded-lg border border-[var(--j-border)] bg-[var(--j-surface)] px-2 py-0.5 text-xs font-medium text-[var(--j-text-secondary)]"
                    >
                      #{tg}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {customEntries.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold tracking-wider text-[var(--j-text-muted)] uppercase">
                  Custom properties
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {customEntries.map(([key, val]) => {
                    const display =
                      typeof val === 'object' && val !== null
                        ? [val.text, val.number].filter(Boolean).join(' · ')
                        : String(val);
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-3.5 py-2.5"
                      >
                        <p className="text-[11px] text-[var(--j-text-muted)]">
                          {getFieldName(key)}
                        </p>
                        <p className="mt-0.5 text-sm font-medium text-[var(--j-text)]">{display}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <h3 className="text-[11px] font-semibold tracking-wider text-[var(--j-text-muted)] uppercase">
                Execution notes
              </h3>
              <p className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-3.5 text-sm leading-relaxed text-[var(--j-text-secondary)] whitespace-pre-wrap">
                {trade.notes || 'No execution notes recorded.'}
              </p>
            </div>

            {trade.images && trade.images.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold tracking-wider text-[var(--j-text-muted)] uppercase">
                  Chart screenshots ({trade.images.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {trade.images.map((img) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setLightboxImage(img.dataUrl)}
                      className="relative group rounded-xl overflow-hidden border border-[var(--j-border-strong)] bg-[var(--j-bg)] aspect-video text-left"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name || 'Trade screenshot'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 text-[11px] font-medium text-white">
                        <ZoomIn className="w-3 h-3" />
                        Inspect
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-[var(--j-border)] pb-safe flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => onDelete(trade)}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--j-error)]/30 bg-[var(--j-error-soft)] px-3.5 text-sm font-semibold text-[var(--j-error)] hover:opacity-90 transition"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDuplicate(trade)}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3.5 text-sm font-semibold text-[var(--j-text)] hover:opacity-90 transition"
              >
                <Copy className="w-4 h-4 text-[var(--j-text-secondary)]" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                onClick={() => onEdit(trade)}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-accent)] px-4 text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 transition"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit</span>
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close fullscreen preview"
            className="fixed top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-white/20 bg-black/60 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Expanded chart screenshot"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88dvh] rounded-xl object-contain"
          />
        </div>
      )}
    </>
  );
};
