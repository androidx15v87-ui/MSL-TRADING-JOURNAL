import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { NOX_EASE } from '../components/MotionPrimitives';
import {
  calculateStats,
  formatDate,
  formatMetric,
  formatTime,
  formatTradePnL,
  getMostProfitableWeekday,
  groupPerformanceByWeekday,
  isoDate,
} from '../lib/calculations';
import type { JournalSettings, Trade } from '../types/journal';

interface CalendarScreenProps {
  trades: Trade[];
  settings?: JournalSettings;
  activeJournalName?: string;
  onLogTradeForDate: (dateIso: string) => void;
  onSelectTrade: (trade: Trade) => void;
}

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export const CalendarScreen: React.FC<CalendarScreenProps> = React.memo(({
  trades,
  settings,
  activeJournalName,
  onLogTradeForDate,
  onSelectTrade,
}) => {
  const todayIso = isoDate(new Date());
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [weekdayScope, setWeekdayScope] = useState<'month' | 'all'>('month');

  const tradesByDate = useMemo(() => {
    const map = new Map<string, Trade[]>();
    for (const t of trades) {
      const key = t.date.slice(0, 10);
      const arr = map.get(key) || [];
      arr.push(t);
      map.set(key, arr);
    }
    return map;
  }, [trades]);

  const calendarCells = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - offset);

    return Array.from({ length: 42 }, (_, idx) => {
      const d = new Date(start);
      d.setDate(start.getDate() + idx);
      const key = isoDate(d);
      const dayTrades = tradesByDate.get(key) || [];
      const dayStats = calculateStats(dayTrades, {
        defaultUnit: settings?.defaultPnlUnit,
        defaultCurrency: settings?.currency,
      });
      return {
        key,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === month,
        isToday: key === todayIso,
        trades: dayTrades,
        executedCount: dayStats.totalTrades,
        missedCount: dayStats.missed.length,
        netR: dayStats.netR,
        primaryUnit: dayStats.primaryUnit,
        primaryCurrency: dayStats.primaryCurrency,
      };
    });
  }, [viewMonth, tradesByDate, todayIso, settings?.defaultPnlUnit, settings?.currency]);

  const maxAbsMonthDay = useMemo(() => {
    const vals = calendarCells
      .filter((c) => c.inMonth && c.executedCount > 0)
      .map((c) => Math.abs(c.netR));
    return Math.max(0.5, ...vals);
  }, [calendarCells]);

  const viewMonthPrefix = `${viewMonth.getFullYear()}-${String(viewMonth.getMonth() + 1).padStart(2, '0')}`;

  const monthSummary = useMemo(() => {
    const monthTrades = trades.filter((t) => (t.date || '').slice(0, 7) === viewMonthPrefix);
    const stats = calculateStats(monthTrades, {
      defaultUnit: settings?.defaultPnlUnit,
      defaultCurrency: settings?.currency,
    });
    const activeMonthCells = calendarCells.filter((c) => c.inMonth && c.executedCount > 0);
    const winDays = activeMonthCells.filter((c) => c.netR > 0).length;
    const lossDays = activeMonthCells.filter((c) => c.netR < 0).length;
    const bestDayCell = activeMonthCells.reduce<(typeof activeMonthCells)[number] | null>(
      (best, cur) => (!best || cur.netR > best.netR ? cur : best),
      null
    );
    return {
      netR: stats.netR,
      executedCount: stats.totalTrades,
      winDays,
      lossDays,
      bestDayCell,
      primaryUnit: stats.primaryUnit,
      primaryCurrency: stats.primaryCurrency,
    };
  }, [trades, viewMonthPrefix, calendarCells, settings?.defaultPnlUnit, settings?.currency]);

  const selectedDayTrades = useMemo(() => {
    return [...(tradesByDate.get(selectedDate) || [])].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
  }, [tradesByDate, selectedDate]);

  const selectedDayStats = useMemo(
    () =>
      calculateStats(selectedDayTrades, {
        defaultUnit: settings?.defaultPnlUnit,
        defaultCurrency: settings?.currency,
      }),
    [selectedDayTrades, settings?.defaultPnlUnit, settings?.currency]
  );

  const monthTitle = viewMonth.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const jumpToToday = () => {
    const now = new Date();
    setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(isoDate(now));
  };

  const weekdayAnalytics = useMemo(() => {
    const scopedTrades =
      weekdayScope === 'month'
        ? trades.filter((t) => (t.date || '').slice(0, 7) === viewMonthPrefix)
        : trades;

    const scopedStats = calculateStats(scopedTrades, {
      defaultUnit: settings?.defaultPnlUnit,
      defaultCurrency: settings?.currency,
    });
    const unitFilter = scopedStats.isMixedUnits ? scopedStats.primaryUnit : undefined;
    const days = groupPerformanceByWeekday(scopedTrades, unitFilter);
    const bestDay = getMostProfitableWeekday(days);

    return {
      days,
      bestDay,
      totalWins: scopedStats.wins.length,
      totalLosses: scopedStats.losses.length,
      totalExecuted: scopedStats.totalTrades,
      primaryUnit: scopedStats.primaryUnit,
      primaryCurrency: scopedStats.primaryCurrency,
    };
  }, [trades, weekdayScope, viewMonthPrefix, settings?.defaultPnlUnit, settings?.currency]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--j-text-muted)] uppercase tracking-[0.14em]">
            Consistency
          </p>
          <h2 className="mt-1 font-display text-2xl font-extrabold text-[var(--j-text)]">
            Trading calendar
          </h2>
          <p className="mt-1 text-sm text-[var(--j-text-secondary)]">
            {activeJournalName
              ? `Daily P&L and executions in ${activeJournalName}.`
              : 'Tap any date to inspect its trades or add a new entry.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onLogTradeForDate(selectedDate)}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--j-accent)] px-4 text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 transition whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Log trade</span>
        </button>
      </div>

      {/* Monthly Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Month net</p>
          <p
            className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${
              monthSummary.netR < 0
                ? 'text-[var(--j-error)]'
                : monthSummary.netR > 0
                ? 'text-[var(--j-success)]'
                : 'text-[var(--j-text)]'
            }`}
          >
            {monthSummary.executedCount > 0
              ? formatMetric(
                  monthSummary.netR,
                  monthSummary.primaryUnit,
                  monthSummary.primaryCurrency
                )
              : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Green / Red days</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--j-text)]">
            <span className="text-[var(--j-success)]">{monthSummary.winDays}</span>
            <span className="text-[var(--j-text-muted)]"> / </span>
            <span className="text-[var(--j-error)]">{monthSummary.lossDays}</span>
          </p>
        </div>
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Month trades</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--j-text)]">
            {monthSummary.executedCount}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Best day</p>
          <p
            className={`mt-0.5 font-mono text-lg font-bold tabular-nums truncate ${
              monthSummary.bestDayCell && monthSummary.bestDayCell.netR > 0
                ? 'text-[var(--j-success)]'
                : 'text-[var(--j-text)]'
            }`}
          >
            {monthSummary.bestDayCell
              ? formatMetric(
                  monthSummary.bestDayCell.netR,
                  monthSummary.bestDayCell.primaryUnit,
                  monthSummary.bestDayCell.primaryCurrency,
                  { decimals: monthSummary.bestDayCell.primaryUnit === 'money' ? 0 : 1 }
                )
              : '—'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Calendar Grid with subtle P&L Heatmap */}
        <article className="lg:col-span-7 xl:col-span-8 rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3 pb-4">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="text-center">
              <h3 className="font-display text-base sm:text-lg font-bold text-[var(--j-text)]">
                {monthTitle}
              </h3>
              <button
                type="button"
                onClick={jumpToToday}
                className="mt-0.5 text-xs font-semibold text-[var(--j-accent)] hover:opacity-80"
              >
                Today
              </button>
            </div>

            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center pb-2">
            {WEEKDAYS.map((wd) => (
              <span
                key={wd}
                className="text-[10px] font-semibold tracking-wider text-[var(--j-text-muted)]"
              >
                {wd}
              </span>
            ))}
          </div>

          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={viewMonthPrefix}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: NOX_EASE }}
            className="grid grid-cols-7 gap-1.5"
          >
            {calendarCells.map((cell) => {
              const isSelected = cell.key === selectedDate;
              const hasExecuted = cell.executedCount > 0;
              const hasOnlyMissed = !hasExecuted && cell.missedCount > 0;
              const isPositive = hasExecuted && cell.netR > 0;
              const isNegative = hasExecuted && cell.netR < 0;
              const intensity = hasExecuted
                ? Math.min(1, Math.max(0.2, Math.abs(cell.netR) / maxAbsMonthDay))
                : 0;
              const tintBg =
                cell.inMonth && isPositive
                  ? `color-mix(in srgb, var(--j-success) ${Math.round(8 + intensity * 20)}%, var(--j-surface))`
                  : cell.inMonth && isNegative
                  ? `color-mix(in srgb, var(--j-error) ${Math.round(8 + intensity * 20)}%, var(--j-surface))`
                  : undefined;

              let borderClass = 'border-[var(--j-border)] bg-[var(--j-surface)] text-[var(--j-text-secondary)]';
              if (!cell.inMonth) {
                borderClass = 'border-transparent bg-transparent text-[var(--j-text-muted)] opacity-45';
              } else if (isPositive) {
                borderClass = 'border-[var(--j-success)]/35 text-[var(--j-text)]';
              } else if (isNegative) {
                borderClass = 'border-[var(--j-error)]/35 text-[var(--j-text)]';
              } else if (hasExecuted) {
                borderClass = 'border-[var(--j-border-strong)] bg-[var(--j-elevated)] text-[var(--j-text)]';
              } else if (hasOnlyMissed) {
                borderClass = 'border-[var(--j-warning)]/35 bg-[var(--j-warning-soft)] text-[var(--j-text)]';
              }

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDate(cell.key)}
                  style={tintBg ? { backgroundColor: tintBg } : undefined}
                  className={`min-h-[54px] sm:min-h-[64px] rounded-xl border p-1.5 flex flex-col justify-between text-left transition ${borderClass} ${
                    isSelected ? 'ring-2 ring-[var(--j-accent)]' : ''
                  } ${cell.isToday && !isSelected ? 'border-[var(--j-accent)]' : ''}`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        cell.isToday ? 'text-[var(--j-accent)]' : ''
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {(hasExecuted || hasOnlyMissed) && (
                      <span
                        className={`text-[9px] font-mono font-bold tabular-nums ${
                          isPositive
                            ? 'text-[var(--j-success)]'
                            : isNegative
                            ? 'text-[var(--j-error)]'
                            : hasOnlyMissed
                            ? 'text-[var(--j-warning)]'
                            : 'text-[var(--j-text-muted)]'
                        }`}
                      >
                        {cell.trades.length}
                      </span>
                    )}
                  </div>

                  {hasExecuted ? (
                    <span
                      className={`font-mono text-[10px] font-bold tabular-nums truncate ${
                        isPositive
                          ? 'text-[var(--j-success)]'
                          : isNegative
                          ? 'text-[var(--j-error)]'
                          : 'text-[var(--j-text-secondary)]'
                      }`}
                    >
                      {formatMetric(cell.netR, cell.primaryUnit, cell.primaryCurrency, {
                        decimals: cell.primaryUnit === 'money' ? 0 : 1,
                      })}
                    </span>
                  ) : hasOnlyMissed ? (
                    <span className="text-[10px] font-medium text-[var(--j-warning)] truncate">
                      {cell.missedCount} miss
                    </span>
                  ) : null}
                </button>
              );
            })}
          </motion.div>
          </AnimatePresence>
        </article>

        {/* Day Review Panel */}
        <article className="lg:col-span-5 xl:col-span-4 rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 flex flex-col justify-between">
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={selectedDate}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: NOX_EASE }}
          >
            <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
              Day review
            </p>
            <h3 className="mt-1 font-display text-lg font-bold text-[var(--j-text)]">
              {formatDate(selectedDate, {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}
            </h3>
            <p className="mt-1 text-xs text-[var(--j-text-secondary)] tabular-nums">
              {selectedDayTrades.length === 0 ? (
                'No trades recorded for this date.'
              ) : (
                <>
                  {selectedDayStats.totalTrades > 0 && (
                    <>
                      {selectedDayStats.totalTrades} executed · Net{' '}
                      {formatMetric(
                        selectedDayStats.netR,
                        selectedDayStats.primaryUnit,
                        selectedDayStats.primaryCurrency
                      )}
                    </>
                  )}
                  {selectedDayStats.missed.length > 0 && (
                    <span className="text-[var(--j-warning)] font-semibold">
                      {selectedDayStats.totalTrades > 0 ? ' · ' : ''}
                      {selectedDayStats.missed.length} missed
                    </span>
                  )}
                </>
              )}
            </p>

            <div className="mt-4 space-y-2.5">
              {selectedDayTrades.length === 0 ? (
                <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] py-8 px-4 text-center text-xs text-[var(--j-text-muted)]">
                  Nothing logged yet for this session.
                </div>
              ) : (
                selectedDayTrades.map((t) => {
                  const color =
                    t.result === 'Win'
                      ? 'text-[var(--j-success)]'
                      : t.result === 'Loss'
                      ? 'text-[var(--j-error)]'
                      : t.result === 'Missed'
                      ? 'text-[var(--j-warning)]'
                      : 'text-[var(--j-text-secondary)]';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelectTrade(t)}
                      className="w-full rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] hover:border-[var(--j-border-strong)] px-3.5 py-2.5 text-left transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[var(--j-text)]">
                          {t.pair} · {t.direction}
                        </span>
                        <span className={`font-mono text-sm font-bold tabular-nums ${color}`}>
                          {formatTradePnL(t, settings?.defaultPnlUnit, settings?.currency)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--j-text-muted)]">
                        {formatTime(t.date)} · {t.setup} · {t.session} · {t.result}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
          </AnimatePresence>

          <button
            type="button"
            onClick={() => onLogTradeForDate(selectedDate)}
            className="mt-5 w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-4 text-sm font-semibold text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition"
          >
            <Plus className="w-4 h-4 text-[var(--j-accent)]" />
            <span>Log trade for this day</span>
          </button>
        </article>
      </div>

      {/* Day-of-Week Wins & Losses Breakdown */}
      <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--j-border)]">
          <div>
            <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
              Weekday scorecard
            </p>
            <h3 className="text-base font-bold text-[var(--j-text)]">
              Monday – Sunday
            </h3>
            <p className="mt-0.5 text-xs text-[var(--j-text-secondary)] tabular-nums">
              {weekdayScope === 'month' ? monthTitle : 'All recorded trades'} ·{' '}
              <strong className="font-mono text-[var(--j-success)]">
                {weekdayAnalytics.totalWins}W
              </strong>{' '}
              /{' '}
              <strong className="font-mono text-[var(--j-error)]">
                {weekdayAnalytics.totalLosses}L
              </strong>
            </p>
          </div>

          <div
            role="group"
            aria-label="Weekday summary scope"
            className="inline-flex items-center rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] p-1 self-start sm:self-auto shrink-0"
          >
            <button
              type="button"
              onClick={() => setWeekdayScope('month')}
              className={`min-h-[32px] rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                weekdayScope === 'month'
                  ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                  : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
              }`}
            >
              This month
            </button>
            <button
              type="button"
              onClick={() => setWeekdayScope('all')}
              className={`min-h-[32px] rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                weekdayScope === 'all'
                  ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                  : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
              }`}
            >
              All time
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {weekdayAnalytics.days.map((day) => {
            const isTop =
              Boolean(weekdayAnalytics.bestDay) &&
              weekdayAnalytics.bestDay!.dayIndex === day.dayIndex &&
              day.netR > 0;
            const winShare =
              day.wins + day.losses > 0 ? (day.wins / (day.wins + day.losses)) * 100 : 0;
            const hasWL = day.wins + day.losses > 0;

            return (
              <div
                key={day.dayIndex}
                className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 ${
                  isTop
                    ? 'border-[var(--j-success)]/35 bg-[var(--j-success-soft)]'
                    : 'border-[var(--j-border)] bg-[var(--j-surface)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-[var(--j-text)]">{day.shortLabel}</span>
                  <span
                    className={`font-mono text-[10px] font-semibold tabular-nums ${
                      isTop ? 'text-[var(--j-success)]' : 'text-[var(--j-text-muted)]'
                    }`}
                  >
                    {isTop ? 'Top' : day.executedCount > 0 ? `${Math.round(day.winRate)}%` : '—'}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums text-xs">
                  <span className="font-bold text-[var(--j-success)]">{day.wins}W</span>
                  <span className="font-bold text-[var(--j-error)]">{day.losses}L</span>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-[var(--j-bg)] overflow-hidden flex">
                    {hasWL ? (
                      <>
                        <div
                          className="h-full bg-[var(--j-success)]"
                          style={{ width: `${winShare}%` }}
                        />
                        <div
                          className="h-full bg-[var(--j-error)]"
                          style={{ width: `${100 - winShare}%` }}
                        />
                      </>
                    ) : null}
                  </div>
                  <p
                    className={`font-mono text-[11px] font-bold tabular-nums text-right ${
                      day.unitMatchedCount === 0
                        ? 'text-[var(--j-text-muted)]'
                        : day.netR > 0
                        ? 'text-[var(--j-success)]'
                        : day.netR < 0
                        ? 'text-[var(--j-error)]'
                        : 'text-[var(--j-text-secondary)]'
                    }`}
                  >
                    {day.unitMatchedCount > 0
                      ? formatMetric(
                          day.netR,
                          weekdayAnalytics.primaryUnit,
                          weekdayAnalytics.primaryCurrency,
                          { decimals: weekdayAnalytics.primaryUnit === 'money' ? 0 : 1 }
                        )
                      : '—'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </article>
    </div>
  );
});

CalendarScreen.displayName = 'CalendarScreen';
