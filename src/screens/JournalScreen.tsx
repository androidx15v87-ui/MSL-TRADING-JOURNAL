import React, { useDeferredValue, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  ImageIcon,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { NoxReveal } from '../components/MotionPrimitives';
import {
  calculateStats,
  formatDate,
  formatMetric,
  formatTime,
  formatTradePnL,
  fuzzySearchTrades,
  getAllTradeTags,
  getUnitShortLabel,
} from '../lib/calculations';
import type {
  JournalSettings,
  MetricUnit,
  SessionType,
  SetupType,
  Trade,
  TradeOutcome,
} from '../types/journal';

interface JournalScreenProps {
  trades: Trade[];
  settings?: JournalSettings;
  activeJournalName?: string;
  onOpenNewTrade: () => void;
  onSelectTrade: (trade: Trade) => void;
  onEditTrade?: (trade: Trade) => void;
  onDeleteTrade?: (trade: Trade) => void;
  onExportBackup: () => void;
  onExportCSV: (filteredTrades: Trade[]) => void;
  onOpenImportCSV?: () => void;
}

const OUTCOME_TABS: Array<{ value: '' | TradeOutcome; label: string }> = [
  { value: '', label: 'All' },
  { value: 'Win', label: 'Wins' },
  { value: 'Loss', label: 'Losses' },
  { value: 'BE', label: 'BE' },
  { value: 'Missed', label: 'Missed' },
];

interface SwipeableTradeCardProps {
  trade: Trade;
  settings?: JournalSettings;
  onSelect: (trade: Trade) => void;
  onEdit?: (trade: Trade) => void;
  onDelete?: (trade: Trade) => void;
}

const SwipeableTradeCard: React.FC<SwipeableTradeCardProps> = ({
  trade,
  settings,
  onSelect,
  onEdit,
  onDelete,
}) => {
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const swipingRef = useRef(false);
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const outcomeColor =
    trade.result === 'Win'
      ? 'text-[var(--j-success)]'
      : trade.result === 'Loss'
      ? 'text-[var(--j-error)]'
      : trade.result === 'Missed'
      ? 'text-[var(--j-warning)]'
      : 'text-[var(--j-text-secondary)]';
  const tradeTags = Array.isArray(trade.tags) ? trade.tags.filter(Boolean) : [];

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!onEdit && !onDelete) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    swipingRef.current = false;
    setDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;
    if (!swipingRef.current) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        startXRef.current = null;
        setDragging(false);
        return;
      }
      if (Math.abs(dx) > 10) swipingRef.current = true;
    }
    if (swipingRef.current) {
      const min = onDelete ? -92 : 0;
      const max = onEdit ? 92 : 0;
      setOffsetX(Math.max(min, Math.min(max, dx)));
    }
  };

  const finishSwipe = () => {
    const finalX = offsetX;
    startXRef.current = null;
    startYRef.current = null;
    setDragging(false);
    setOffsetX(0);
    if (finalX >= 68 && onEdit) {
      onEdit(trade);
    } else if (finalX <= -68 && onDelete) {
      onDelete(trade);
    }
  };

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[var(--j-surface)] border border-[var(--j-border)]">
      {/* Revealed Swipe Action Rail */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-between px-4 text-xs font-semibold"
      >
        <div
          className={`inline-flex items-center gap-1.5 text-[var(--j-accent)] transition-opacity ${
            offsetX > 20 ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <Pencil className="w-4 h-4" />
          <span>Edit</span>
        </div>
        <div
          className={`inline-flex items-center gap-1.5 text-[var(--j-error)] transition-opacity ${
            offsetX < -20 ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <span>Delete</span>
          <Trash2 className="w-4 h-4" />
        </div>
      </div>

      {/* Foreground Card */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={finishSwipe}
        onTouchCancel={finishSwipe}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="relative bg-[var(--j-bg-secondary)]"
      >
        <button
          type="button"
          onClick={() => {
            if (Math.abs(offsetX) < 12) onSelect(trade);
          }}
          className="perf-row w-full p-4 text-left"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display text-base font-bold text-[var(--j-text)]">
                  {trade.pair}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    trade.direction === 'Long'
                      ? 'bg-[var(--j-success-soft)] text-[var(--j-success)]'
                      : 'bg-[var(--j-error-soft)] text-[var(--j-error)]'
                  }`}
                >
                  {trade.direction}
                </span>
                {trade.images && trade.images.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--j-text-muted)]">
                    <ImageIcon className="w-3 h-3" />
                    {trade.images.length}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[var(--j-text-muted)]">
                {formatDate(trade.date)} {formatTime(trade.date)} · {trade.setup} · {trade.session}
              </p>
              {tradeTags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {tradeTags.map((tg) => (
                    <span
                      key={tg}
                      className="rounded-md bg-[var(--j-surface)] border border-[var(--j-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--j-text-secondary)]"
                    >
                      #{tg}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="text-right shrink-0">
              <p className={`font-mono text-base font-bold tabular-nums ${outcomeColor}`}>
                {formatTradePnL(trade, settings?.defaultPnlUnit, settings?.currency)}
              </p>
              <p className="text-xs font-medium text-[var(--j-text-muted)]">{trade.result}</p>
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};

export const JournalScreen: React.FC<JournalScreenProps> = React.memo(({
  trades,
  settings,
  activeJournalName,
  onOpenNewTrade,
  onSelectTrade,
  onEditTrade,
  onDeleteTrade,
  onExportBackup,
  onExportCSV,
  onOpenImportCSV,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'' | TradeOutcome>('');
  const [setupFilter, setSetupFilter] = useState<'' | SetupType>('');
  const [sessionFilter, setSessionFilter] = useState<'' | SessionType>('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<MetricUnit | undefined>(undefined);
  const deferredSearchQuery = useDeferredValue(searchQuery);

  const availableTags = useMemo(() => getAllTradeTags(trades), [trades]);

  const filteredTrades = useMemo(() => {
    const base = trades.filter((t) => {
      if (outcomeFilter && t.result !== outcomeFilter) return false;
      if (setupFilter && t.setup !== setupFilter) return false;
      if (sessionFilter && t.session !== sessionFilter) return false;
      if (selectedTags.length > 0) {
        const tradeTagSet = new Set((t.tags || []).map((tg) => tg.toLowerCase()));
        const matchesAll = selectedTags.every((sel) => tradeTagSet.has(sel.toLowerCase()));
        if (!matchesAll) return false;
      }
      return true;
    });
    return fuzzySearchTrades(base, deferredSearchQuery);
  }, [trades, deferredSearchQuery, outcomeFilter, setupFilter, sessionFilter, selectedTags]);

  const filteredStats = useMemo(
    () =>
      calculateStats(filteredTrades, {
        unit: selectedUnit,
        defaultUnit: settings?.defaultPnlUnit,
        defaultCurrency: settings?.currency,
      }),
    [filteredTrades, selectedUnit, settings?.defaultPnlUnit, settings?.currency]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() || outcomeFilter || setupFilter || sessionFilter || selectedTags.length > 0
  );

  const toggleTagFilter = (tag: string) => {
    setSelectedTags((prev) => {
      const exists = prev.some((x) => x.toLowerCase() === tag.toLowerCase());
      if (exists) {
        return prev.filter((x) => x.toLowerCase() !== tag.toLowerCase());
      }
      return [...prev, tag];
    });
  };

  const clearFilters = () => {
    setSearchQuery('');
    setOutcomeFilter('');
    setSetupFilter('');
    setSessionFilter('');
    setSelectedTags([]);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--j-text-muted)] uppercase tracking-[0.14em]">
            Trade ledger
          </p>
          <h2 className="mt-1 font-display text-2xl font-extrabold text-[var(--j-text)]">
            Trade journal
          </h2>
          <p className="mt-1 text-sm text-[var(--j-text-secondary)]">
            {activeJournalName
              ? `All executions recorded inside ${activeJournalName}.`
              : 'Search, filter, and inspect every recorded execution.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportBackup}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3.5 py-2 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[var(--j-text-secondary)]" />
            <span>Backup</span>
          </button>

          {onOpenImportCSV && (
            <button
              type="button"
              onClick={onOpenImportCSV}
              title="Import trades from a CSV file"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3.5 py-2 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--j-text-secondary)]" />
              <span>Import CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onExportCSV(filteredTrades)}
            title="Export filtered rows as CSV"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3.5 py-2 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--j-text-secondary)]" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewTrade}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-accent)] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 active:scale-[0.98] transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Log trade</span>
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <NoxReveal delay={0.04}>
      <div className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--j-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pair, setup, tag, or notes…"
              aria-label="Search trades"
              className="w-full min-h-[44px] rounded-xl glass-input pl-10 pr-10 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter by outcome"
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] p-1"
            >
              {OUTCOME_TABS.map((tab) => {
                const active = outcomeFilter === tab.value;
                return (
                  <button
                    key={tab.label}
                    type="button"
                    onClick={() => setOutcomeFilter(tab.value)}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition whitespace-nowrap ${
                      active
                        ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                        : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <select
              value={setupFilter}
              onChange={(e) => setSetupFilter(e.target.value as '' | SetupType)}
              aria-label="Filter by setup"
              className="min-h-[42px] rounded-xl glass-input px-3 py-2 text-xs font-semibold text-[var(--j-text)]"
            >
              <option value="">All setups</option>
              <option value="Reversal">Reversal</option>
              <option value="Continuation">Continuation</option>
              <option value="Breakout">Breakout</option>
              <option value="Other">Other</option>
            </select>

            <select
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value as '' | SessionType)}
              aria-label="Filter by session"
              className="min-h-[42px] rounded-xl glass-input px-3 py-2 text-xs font-semibold text-[var(--j-text)]"
            >
              <option value="">All sessions</option>
              <option value="London">London</option>
              <option value="New York">New York</option>
              <option value="Asia">Asia</option>
              <option value="Overlap">Overlap</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>

        {/* Tag Filters */}
        {availableTags.length > 0 && (
          <div className="pt-2 border-t border-[var(--j-border)] flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[11px] font-semibold text-[var(--j-text-muted)] shrink-0 pr-1">
              Labels:
            </span>
            <button
              type="button"
              onClick={() => setSelectedTags([])}
              className={`min-h-[30px] rounded-lg px-2.5 py-1 text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                selectedTags.length === 0
                  ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-text)]'
                  : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
              }`}
            >
              All
            </button>
            {availableTags.map(({ tag, count }) => {
              const active = selectedTags.some((x) => x.toLowerCase() === tag.toLowerCase());
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTagFilter(tag)}
                  className={`min-h-[30px] rounded-lg px-2.5 py-1 text-xs font-semibold border transition whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-text)]'
                      : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                  }`}
                >
                  #{tag} ({count})
                </button>
              );
            })}
          </div>
        )}

        {/* Filtered Stats Strip */}
        <div className="pt-2 border-t border-[var(--j-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--j-text-muted)]">
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span className="rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-2.5 py-1 text-[var(--j-text-secondary)]">
              Showing <strong className="text-[var(--j-text)]">{filteredTrades.length}</strong> of{' '}
              {trades.length}
            </span>
            {filteredStats.totalTrades > 0 && (
              <>
                <span className="rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-2.5 py-1">
                  Net:{' '}
                  <strong
                    className={`font-mono ${
                      filteredStats.netR < 0
                        ? 'text-[var(--j-error)]'
                        : 'text-[var(--j-success)]'
                    }`}
                  >
                    {formatMetric(
                      filteredStats.netR,
                      filteredStats.primaryUnit,
                      filteredStats.primaryCurrency
                    )}
                  </strong>
                </span>
                <span className="rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-2.5 py-1">
                  WR:{' '}
                  <strong className="font-mono text-[var(--j-text)]">
                    {Math.round(filteredStats.winRate)}%
                  </strong>
                </span>
                <span className="rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-2.5 py-1">
                  Exp:{' '}
                  <strong className="font-mono text-[var(--j-text)]">
                    {formatMetric(
                      filteredStats.expectancy,
                      filteredStats.primaryUnit,
                      filteredStats.primaryCurrency
                    )}
                  </strong>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {filteredStats.unitBreakdown.length > 1 && (
              <div className="flex items-center gap-1">
                {filteredStats.unitBreakdown.map((u) => (
                  <button
                    key={u.unit}
                    type="button"
                    onClick={() => setSelectedUnit(u.unit)}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold border transition tabular-nums ${
                      u.unit === filteredStats.primaryUnit
                        ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-text)]'
                        : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
                    }`}
                  >
                    {getUnitShortLabel(u.unit, u.currency)}
                  </button>
                ))}
              </div>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="font-semibold text-[var(--j-accent)] hover:opacity-80"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </div>
      </NoxReveal>

      {/* Empty State or Ledger */}
      <NoxReveal delay={0.08}>
      {filteredTrades.length === 0 ? (
        <div className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] px-6 py-14 text-center space-y-3">
          <h3 className="font-display text-lg font-bold text-[var(--j-text)]">No trades found</h3>
          <p className="text-sm text-[var(--j-text-secondary)] max-w-sm mx-auto">
            {hasActiveFilters
              ? 'No entries matched your current filters. Reset them to view all trades.'
              : 'Log your first trade to begin tracking performance in this journal.'}
          </p>
          <div className="pt-2">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-[42px] rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-4 py-2 text-sm font-semibold text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition"
              >
                Reset filters
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenNewTrade}
                className="min-h-[42px] rounded-xl bg-[var(--j-accent)] px-5 py-2 text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 transition"
              >
                Log your first trade
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Swipeable Trade Cards */}
          <div className="md:hidden space-y-2.5">
            {(onEditTrade || onDeleteTrade) && (
              <p className="text-[11px] text-[var(--j-text-muted)] px-1">
                Swipe right to edit · Swipe left to delete
              </p>
            )}
            {filteredTrades.map((t) => (
              <SwipeableTradeCard
                key={t.id}
                trade={t}
                settings={settings}
                onSelect={onSelectTrade}
                onEdit={onEditTrade}
                onDelete={onDeleteTrade}
              />
            ))}
          </div>

          {/* Desktop Ledger Table */}
          <div className="hidden md:block rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--j-border)] bg-[var(--j-surface)] text-xs font-semibold text-[var(--j-text-muted)]">
                    <th className="py-3.5 px-4">Date &amp; time</th>
                    <th className="py-3.5 px-4">Pair / Asset</th>
                    <th className="py-3.5 px-4">Direction</th>
                    <th className="py-3.5 px-4">Setup</th>
                    <th className="py-3.5 px-4">Session</th>
                    <th className="py-3.5 px-4">Labels</th>
                    <th className="py-3.5 px-4">Outcome</th>
                    <th className="py-3.5 px-4 text-right">Net P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--j-border)] text-sm">
                  {filteredTrades.map((t) => {
                    const outcomeColor =
                      t.result === 'Win'
                        ? 'text-[var(--j-success)]'
                        : t.result === 'Loss'
                        ? 'text-[var(--j-error)]'
                        : t.result === 'Missed'
                        ? 'text-[var(--j-warning)]'
                        : 'text-[var(--j-text-secondary)]';
                    const outcomeBg =
                      t.result === 'Win'
                        ? 'bg-[var(--j-success-soft)] border-[var(--j-success)]/30'
                        : t.result === 'Loss'
                        ? 'bg-[var(--j-error-soft)] border-[var(--j-error)]/30'
                        : t.result === 'Missed'
                        ? 'bg-[var(--j-warning-soft)] border-[var(--j-warning)]/30'
                        : 'bg-[var(--j-surface)] border-[var(--j-border-strong)]';
                    const tradeTags = Array.isArray(t.tags) ? t.tags.filter(Boolean) : [];
                    return (
                      <tr
                        key={t.id}
                        onClick={() => onSelectTrade(t)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectTrade(t);
                          }
                        }}
                        className="perf-row cursor-pointer hover:bg-[var(--j-surface)] focus-visible:bg-[var(--j-surface)] focus-visible:outline-none transition-colors"
                      >
                        <td className="py-3.5 px-4 font-mono text-xs text-[var(--j-text-secondary)] tabular-nums whitespace-nowrap">
                          {formatDate(t.date)} {formatTime(t.date)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <span className="font-bold text-[var(--j-text)]">{t.pair}</span>
                            {t.images && t.images.length > 0 && (
                              <ImageIcon className="w-3.5 h-3.5 text-[var(--j-text-muted)]" />
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                              t.direction === 'Long'
                                ? 'bg-[var(--j-success-soft)] text-[var(--j-success)]'
                                : 'bg-[var(--j-error-soft)] text-[var(--j-error)]'
                            }`}
                          >
                            {t.direction}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-[var(--j-text-secondary)] whitespace-nowrap">
                          {t.setup}
                        </td>
                        <td className="py-3.5 px-4 text-[var(--j-text-secondary)] whitespace-nowrap">
                          {t.session}
                        </td>
                        <td className="py-3.5 px-4 max-w-[190px]">
                          {tradeTags.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {tradeTags.slice(0, 2).map((tg) => (
                                <span
                                  key={tg}
                                  className="rounded-md bg-[var(--j-surface)] border border-[var(--j-border)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--j-text-secondary)]"
                                >
                                  #{tg}
                                </span>
                              ))}
                              {tradeTags.length > 2 && (
                                <span className="text-[11px] text-[var(--j-text-muted)]">
                                  +{tradeTags.length - 2}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--j-text-muted)]">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`rounded-lg border px-2 py-0.5 text-xs font-semibold ${outcomeColor} ${outcomeBg}`}
                          >
                            {t.result}
                          </span>
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${outcomeColor}`}
                        >
                          {formatTradePnL(t, settings?.defaultPnlUnit, settings?.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      </NoxReveal>
    </div>
  );
});

JournalScreen.displayName = 'JournalScreen';
