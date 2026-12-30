import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnimatePresence, motion } from 'motion/react';
import { NOX_EASE, NoxReveal } from '../components/MotionPrimitives';
import { generateWeeklyDebrief } from '../lib/aiClient';
import {
  calculateChecklistAdherenceSummary,
  calculateStats,
  formatDate,
  formatMetric,
  formatTradePnL,
  getMostProfitableWeekday,
  getUnitLongLabel,
  getUnitShortLabel,
  groupPerformance,
  groupPerformanceByTag,
  groupPerformanceByWeekday,
  normalizeMetricUnit,
} from '../lib/calculations';
import type {
  JournalSettings,
  MetricUnit,
  Trade,
  WeeklyDebriefReport,
} from '../types/journal';

interface AnalyticsScreenProps {
  trades: Trade[];
  settings?: JournalSettings;
  activeJournalName?: string;
  onSelectTrade: (trade: Trade) => void;
  onOpenJarvisWithPrompt?: (prompt: string) => void;
}

type DebriefWindow = 7 | 30;

export const AnalyticsScreen: React.FC<AnalyticsScreenProps> = React.memo(({
  trades,
  settings,
  activeJournalName,
  onSelectTrade,
  onOpenJarvisWithPrompt,
}) => {
  const [selectedUnit, setSelectedUnit] = useState<MetricUnit | undefined>(undefined);
  const [debriefWindow, setDebriefWindow] = useState<DebriefWindow>(7);
  const [debrief, setDebrief] = useState<WeeklyDebriefReport | null>(null);
  const [debriefLoading, setDebriefLoading] = useState(false);
  const [debriefError, setDebriefError] = useState<string | null>(null);

  const stats = useMemo(
    () =>
      calculateStats(trades, {
        unit: selectedUnit,
        defaultUnit: settings?.defaultPnlUnit,
        defaultCurrency: settings?.currency,
      }),
    [trades, selectedUnit, settings?.defaultPnlUnit, settings?.currency]
  );

  const activeUnit = stats.primaryUnit;
  const activeCurrency = stats.primaryCurrency;
  const unitShort = getUnitShortLabel(activeUnit, activeCurrency);
  const unitFilter = stats.isMixedUnits ? activeUnit : undefined;

  const bySetup = useMemo(
    () => groupPerformance(trades, 'setup', unitFilter),
    [trades, unitFilter]
  );
  const bySession = useMemo(
    () => groupPerformance(trades, 'session', unitFilter),
    [trades, unitFilter]
  );
  const byTag = useMemo(
    () => groupPerformanceByTag(trades, unitFilter),
    [trades, unitFilter]
  );
  const byWeekday = useMemo(
    () => groupPerformanceByWeekday(trades, unitFilter),
    [trades, unitFilter]
  );
  const mostProfitableWeekday = useMemo(
    () => getMostProfitableWeekday(byWeekday),
    [byWeekday]
  );
  const adherence = useMemo(
    () => calculateChecklistAdherenceSummary(trades),
    [trades]
  );

  const recentTrades = useMemo(() => {
    const unitMatched = unitFilter
      ? trades.filter((t) => normalizeMetricUnit(t.pnlUnit, 'r') === unitFilter)
      : trades;
    return [...unitMatched]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 14)
      .reverse();
  }, [trades, unitFilter]);

  const dailyBars = useMemo(() => {
    const map = new Map<string, { dateKey: string; label: string; netR: number; count: number; wins: number; losses: number }>();
    const executed = trades.filter((t) => {
      if (t.result === 'Missed') return false;
      if (unitFilter && normalizeMetricUnit(t.pnlUnit, 'r') !== unitFilter) return false;
      return true;
    });
    for (const t of executed) {
      const dateKey = String(t.date || '').slice(0, 10);
      if (!dateKey) continue;
      const cur = map.get(dateKey) || {
        dateKey,
        label: formatDate(t.date, { day: 'numeric', month: 'short' }),
        netR: 0,
        count: 0,
        wins: 0,
        losses: 0,
      };
      cur.netR = Math.round((cur.netR + Number(t.r || 0)) * 100) / 100;
      cur.count += 1;
      if (t.result === 'Win') cur.wins += 1;
      else if (t.result === 'Loss') cur.losses += 1;
      map.set(dateKey, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .slice(-14);
  }, [trades, unitFilter]);

  const debriefPeriodTrades = useMemo(() => {
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - (debriefWindow - 1));
    const cutoffMs = cutoff.getTime();
    return trades.filter((t) => {
      const ms = new Date(t.date).getTime();
      if (!Number.isFinite(ms)) return false;
      if (unitFilter && normalizeMetricUnit(t.pnlUnit, 'r') !== unitFilter) return false;
      return ms >= cutoffMs;
    });
  }, [trades, debriefWindow, unitFilter]);

  const debriefPeriodStats = useMemo(
    () =>
      calculateStats(debriefPeriodTrades, {
        unit: activeUnit,
        defaultUnit: settings?.defaultPnlUnit,
        defaultCurrency: settings?.currency,
      }),
    [debriefPeriodTrades, activeUnit, settings?.defaultPnlUnit, settings?.currency]
  );

  const handleGenerateDebrief = async () => {
    setDebriefError(null);
    const label = debriefWindow === 7 ? 'Last 7 days' : 'Last 30 days';
    const sourceTrades = debriefPeriodTrades.length > 0 ? debriefPeriodTrades : trades.slice(0, 20);
    const effectiveLabel =
      debriefPeriodTrades.length > 0 ? label : `Recent ${sourceTrades.length} trades`;

    if (sourceTrades.length === 0) {
      setDebriefError('Log at least one trade before generating a debrief.');
      return;
    }

    const effectiveStats =
      debriefPeriodTrades.length > 0
        ? debriefPeriodStats
        : calculateStats(sourceTrades, {
            unit: activeUnit,
            defaultUnit: settings?.defaultPnlUnit,
            defaultCurrency: settings?.currency,
          });

    setDebriefLoading(true);
    try {
      const report = await generateWeeklyDebrief({
        periodLabel: effectiveLabel,
        unit: unitShort,
        journalName: activeJournalName,
        summary: {
          executedTrades: effectiveStats.totalTrades,
          missedTrades: effectiveStats.missed.length,
          netPnl: effectiveStats.netR,
          winRatePercent: Math.round(effectiveStats.winRate),
          profitFactor:
            effectiveStats.profitFactor === Infinity
              ? 'Infinity'
              : Number(effectiveStats.profitFactor.toFixed(2)),
          expectancy: Number(effectiveStats.expectancy.toFixed(2)),
          maxDrawdown: Number(effectiveStats.maxDrawdownR.toFixed(2)),
          avgWinner: Number(effectiveStats.avgWinner.toFixed(2)),
          avgLoser: Number(effectiveStats.avgLoser.toFixed(2)),
          bestSession: effectiveStats.bestSession?.name || null,
        },
        trades: [...sourceTrades]
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 40)
          .map((t) => ({
            date: t.date,
            pair: t.pair,
            direction: t.direction,
            setup: t.setup,
            session: t.session,
            result: t.result,
            r: Number(t.r || 0),
            tags: t.tags,
            notes: t.notes,
          })),
      });
      setDebrief(report);
    } catch (err) {
      setDebriefError(
        err instanceof Error ? err.message : 'Unable to generate debrief right now.'
      );
    } finally {
      setDebriefLoading(false);
    }
  };

  const maxSetupAbs = Math.max(0.1, ...bySetup.map((x) => Math.abs(x.netR)));
  const maxSessionAbs = Math.max(0.1, ...bySession.map((x) => Math.abs(x.netR)));
  const maxTagAbs = Math.max(0.1, ...byTag.map((x) => Math.abs(x.netR)));
  const maxWeekdayAbs = Math.max(0.1, ...byWeekday.map((x) => Math.abs(x.netR)));
  const maxRecentAbs = Math.max(1, ...recentTrades.map((t) => Math.abs(Number(t.r || 0))));

  const streakLabel =
    stats.currentStreak.type === 'Win'
      ? `${stats.currentStreak.count}W`
      : stats.currentStreak.type === 'Loss'
      ? `${stats.currentStreak.count}L`
      : '—';

  const verdictColor =
    debrief?.verdict === 'Strong edge'
      ? 'text-[var(--j-success)] bg-[var(--j-success-soft)] border-[var(--j-success)]/30'
      : debrief?.verdict === 'Needs reset'
      ? 'text-[var(--j-error)] bg-[var(--j-error-soft)] border-[var(--j-error)]/30'
      : 'text-[var(--j-warning)] bg-[var(--j-warning-soft)] border-[var(--j-warning)]/30';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--j-text-muted)] uppercase tracking-[0.14em]">
            Evidence &amp; edge
          </p>
          <h2 className="mt-1 font-display text-2xl font-extrabold text-[var(--j-text)]">
            Performance analytics
          </h2>
          <p className="mt-1 text-sm text-[var(--j-text-secondary)]">
            {activeJournalName
              ? `Computed from executed trades inside ${activeJournalName}.`
              : 'Computed directly from executed trades.'}
          </p>
        </div>

        {stats.unitBreakdown.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {stats.unitBreakdown.map((item) => (
              <button
                key={item.unit}
                type="button"
                onClick={() => setSelectedUnit(item.unit)}
                title={getUnitLongLabel(item.unit, item.currency)}
                className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold border transition tabular-nums ${
                  item.unit === activeUnit
                    ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-text)]'
                    : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                }`}
              >
                {getUnitShortLabel(item.unit, item.currency)} · {item.count}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* One-Tap Weekly N.O.X Performance Debrief */}
      <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--j-accent)]" />
              <h3 className="font-display text-base font-bold text-[var(--j-text)]">
                N.O.X Performance Debrief
              </h3>
            </div>
            <p className="text-xs text-[var(--j-text-secondary)]">
              One-tap review of your edge, execution leaks, and next-week focus.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Debrief window"
              className="inline-flex rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-0.5"
            >
              {([7, 30] as DebriefWindow[]).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setDebriefWindow(days)}
                  className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold transition ${
                    debriefWindow === days
                      ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                      : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleGenerateDebrief()}
              disabled={debriefLoading || trades.length === 0}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-accent)] px-3.5 text-xs font-semibold text-[var(--j-accent-fg)] hover:opacity-90 disabled:opacity-45 transition"
            >
              {debriefLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Analyzing…</span>
                </>
              ) : (
                <span>{debrief ? 'Refresh debrief' : 'Run debrief'}</span>
              )}
            </button>
          </div>
        </div>

        {debriefError && (
          <p className="rounded-xl border border-[var(--j-error)]/30 bg-[var(--j-error-soft)] px-3.5 py-2.5 text-xs text-[var(--j-error)]">
            {debriefError}
          </p>
        )}

        <AnimatePresence initial={false}>
        {debrief && (
          <motion.div
            key="debrief-report"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: NOX_EASE }}
            className="overflow-hidden"
          >
          <div className="pt-3 border-t border-[var(--j-border)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${verdictColor}`}
                  >
                    {debrief.verdict}
                  </span>
                  <span className="text-[11px] text-[var(--j-text-muted)]">
                    {debrief.periodLabel}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[var(--j-text)] leading-snug">
                  {debrief.headline}
                </p>
              </div>

              {onOpenJarvisWithPrompt && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenJarvisWithPrompt(
                      `Let's go deeper on my ${debrief.periodLabel} debrief.\nVerdict: ${debrief.verdict}\nSummary: ${debrief.summary}\nBest edge: ${debrief.bestEdge}\nTop leak: ${debrief.topLeak}\nHelp me turn this into concrete rules for next week.`
                    )
                  }
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3 text-xs font-medium text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition shrink-0"
                >
                  <span>Discuss</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <p className="text-xs sm:text-sm text-[var(--j-text-secondary)] leading-relaxed">
              {debrief.summary}
            </p>

            {debrief.riskAlert && (
              <div className="rounded-xl border border-[var(--j-warning)]/30 bg-[var(--j-warning-soft)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--j-warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{debrief.riskAlert}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-3.5 space-y-1">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--j-success)] uppercase tracking-wider">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Strongest edge</span>
                </p>
                <p className="text-xs text-[var(--j-text-secondary)] leading-relaxed">
                  {debrief.bestEdge}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-3.5 space-y-1">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--j-error)] uppercase tracking-wider">
                  <TrendingDown className="w-3.5 h-3.5" />
                  <span>Primary leak</span>
                </p>
                <p className="text-xs text-[var(--j-text-secondary)] leading-relaxed">
                  {debrief.topLeak}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-3.5 space-y-2">
              <p className="text-[11px] font-semibold text-[var(--j-text-muted)] uppercase tracking-wider">
                Action plan for next session
              </p>
              <ul className="space-y-1.5">
                {debrief.actionPlan.map((step, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-[var(--j-text)]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--j-accent)] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          </motion.div>
        )}
        </AnimatePresence>
      </article>

      {/* Primary KPI Grid */}
      <NoxReveal delay={0.05} className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 sm:p-5">
          <p className="text-xs font-medium text-[var(--j-text-muted)]">Total net</p>
          <p
            className={`mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums ${
              stats.netR < 0 ? 'text-[var(--j-error)]' : 'text-[var(--j-success)]'
            }`}
          >
            {formatMetric(stats.netR, activeUnit, activeCurrency)}
          </p>
          <p className="mt-1.5 text-xs text-[var(--j-text-muted)] tabular-nums">
            {formatMetric(stats.grossWin, activeUnit, activeCurrency, {
              decimals: activeUnit === 'money' ? 0 : 1,
            })}{' '}
            win /{' '}
            {formatMetric(-stats.grossLoss, activeUnit, activeCurrency, {
              decimals: activeUnit === 'money' ? 0 : 1,
            })}{' '}
            loss
          </p>
        </article>

        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 sm:p-5">
          <p className="text-xs font-medium text-[var(--j-text-muted)]">Win rate</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[var(--j-text)]">
            {stats.totalTrades > 0 ? `${Math.round(stats.winRate)}%` : '—'}
          </p>
          <p className="mt-1.5 text-xs text-[var(--j-text-muted)] tabular-nums">
            {stats.totalTrades} executed
            {stats.missed.length > 0 ? ` · ${stats.missed.length} missed` : ''}
          </p>
        </article>

        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 sm:p-5">
          <p className="text-xs font-medium text-[var(--j-text-muted)]">Profit factor</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[var(--j-text)]">
            {stats.totalTrades > 0
              ? stats.profitFactor === Infinity
                ? '∞'
                : stats.profitFactor.toFixed(2)
              : '—'}
          </p>
          <p className="mt-1.5 text-xs text-[var(--j-text-muted)] tabular-nums">
            Exp {formatMetric(stats.expectancy, activeUnit, activeCurrency)}
          </p>
        </article>

        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 sm:p-5">
          <p className="text-xs font-medium text-[var(--j-text-muted)]">Max drawdown</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[var(--j-error)]">
            {stats.totalTrades > 0
              ? formatMetric(-stats.maxDrawdownR, activeUnit, activeCurrency)
              : '—'}
          </p>
          <p className="mt-1.5 text-xs text-[var(--j-text-muted)] tabular-nums">
            Streak {streakLabel} · Best {stats.bestWinStreak}W
          </p>
        </article>
      </NoxReveal>

      {/* Secondary Edge Metrics */}
      <NoxReveal delay={0.09} className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Average winner</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-[var(--j-success)]">
            {formatMetric(stats.avgWinner, activeUnit, activeCurrency)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Average loser</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-[var(--j-error)]">
            {formatMetric(stats.avgLoser, activeUnit, activeCurrency)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Best single trade</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-[var(--j-text)]">
            {stats.totalTrades > 0
              ? formatMetric(stats.bestTradeR, activeUnit, activeCurrency)
              : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 py-3">
          <p className="text-[11px] text-[var(--j-text-muted)]">Top session</p>
          <p className="mt-1 text-base font-bold text-[var(--j-text)] truncate">
            {stats.bestSession ? stats.bestSession.name : '—'}
          </p>
        </div>
      </NoxReveal>

      {/* MSL Checklist Adherence Summary */}
      {adherence.scoredTradesCount > 0 && (
        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--j-border)]">
            <div>
              <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
                Discipline score
              </p>
              <h3 className="text-base font-bold text-[var(--j-text)]">
                MSL checklist adherence
              </h3>
            </div>
            <span className="font-mono text-xl font-bold tabular-nums text-[var(--j-accent)]">
              {adherence.averagePct}% avg
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--j-text-muted)]">Scored trades</p>
              <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-[var(--j-text)]">
                {adherence.scoredTradesCount}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--j-success)]/30 bg-[var(--j-success-soft)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--j-success)]">High adherence (≥80%)</p>
              <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-[var(--j-text)]">
                {adherence.highAdherenceWinRate !== null ? `${adherence.highAdherenceWinRate}% WR` : '—'}{' '}
                <span className="text-xs font-normal text-[var(--j-text-muted)]">
                  ({adherence.highAdherenceCount})
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-[var(--j-warning)]/30 bg-[var(--j-warning-soft)] px-3.5 py-2.5">
              <p className="text-[11px] text-[var(--j-warning)]">Below 80% adherence</p>
              <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-[var(--j-text)]">
                {adherence.lowAdherenceWinRate !== null ? `${adherence.lowAdherenceWinRate}% WR` : '—'}{' '}
                <span className="text-xs font-normal text-[var(--j-text-muted)]">
                  ({adherence.lowAdherenceCount})
                </span>
              </p>
            </div>
          </div>
        </article>
      )}

      {/* Daily Net Bar Breakdown (replaces cumulative equity curve) */}
      {dailyBars.length > 0 && (
        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--j-border)]">
            <div>
              <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
                Daily net
              </p>
              <h3 className="text-base font-bold text-[var(--j-text)]">
                Recent trading days ({unitShort})
              </h3>
            </div>
            <span className="text-xs text-[var(--j-text-muted)] tabular-nums">
              {dailyBars.length} active {dailyBars.length === 1 ? 'day' : 'days'}
            </span>
          </div>

          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyBars} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid
                  stroke="var(--j-border)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--j-text-muted)', fontSize: 11 }}
                  axisLine={{ stroke: 'var(--j-border)' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{
                    fill: 'var(--j-text-muted)',
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) =>
                    formatMetric(v, activeUnit, activeCurrency, {
                      decimals: activeUnit === 'money' ? 0 : 1,
                    })
                  }
                />
                <ReferenceLine y={0} stroke="var(--j-border-strong)" />
                <Tooltip
                  cursor={{ fill: 'var(--j-surface)', opacity: 0.55 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as (typeof dailyBars)[number];
                    return (
                      <div className="rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-elevated)] px-3.5 py-2.5 text-xs space-y-1 shadow-lg">
                        <p className="font-bold text-[var(--j-text)]">{pt.label}</p>
                        <p
                          className={`font-mono font-bold tabular-nums ${
                            pt.netR < 0 ? 'text-[var(--j-error)]' : 'text-[var(--j-success)]'
                          }`}
                        >
                          {formatMetric(pt.netR, activeUnit, activeCurrency)}
                        </p>
                        <p className="text-[var(--j-text-muted)] tabular-nums">
                          {pt.count} trades · {pt.wins}W / {pt.losses}L
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="netR" radius={[6, 6, 0, 0]} maxBarSize={36}>
                  {dailyBars.map((entry) => (
                    <Cell
                      key={entry.dateKey}
                      fill={
                        entry.netR < 0
                          ? 'var(--j-error)'
                          : entry.netR > 0
                          ? 'var(--j-success)'
                          : 'var(--j-text-muted)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
      )}

      {/* Breakdown by Setup, Session, and Label */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[
          {
            eyebrow: 'Strategy edge',
            title: `By setup (${unitShort})`,
            empty: 'Log trades to see setup breakdown.',
            items: bySetup,
            maxAbs: maxSetupAbs,
            prefix: '',
          },
          {
            eyebrow: 'Timing windows',
            title: `By session (${unitShort})`,
            empty: 'Log trades to see session breakdown.',
            items: bySession,
            maxAbs: maxSessionAbs,
            prefix: '',
          },
          {
            eyebrow: 'Execution habits',
            title: 'By label',
            empty: 'Add labels like Patient, A+ Setup, or FOMO when logging trades.',
            items: byTag,
            maxAbs: maxTagAbs,
            prefix: '#',
          },
        ].map((group) => (
          <article
            key={group.title}
            className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 space-y-4"
          >
            <div className="pb-3 border-b border-[var(--j-border)]">
              <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
                {group.eyebrow}
              </p>
              <h3 className="text-base font-bold text-[var(--j-text)]">{group.title}</h3>
            </div>
            <div className="space-y-3.5">
              {group.items.length === 0 ? (
                <p className="text-xs leading-relaxed text-[var(--j-text-muted)]">
                  {group.empty}
                </p>
              ) : (
                group.items.map((item) => {
                  const pct = Math.min(100, (Math.abs(item.netR) / group.maxAbs) * 100);
                  const negative = item.netR < 0;
                  return (
                    <div key={item.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-[var(--j-text)] truncate">
                          {group.prefix}
                          {item.label}{' '}
                          <span className="text-[var(--j-text-muted)] font-normal tabular-nums">
                            ({item.count} · {Math.round(item.winRate)}%)
                          </span>
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            negative ? 'text-[var(--j-error)]' : 'text-[var(--j-success)]'
                          }`}
                        >
                          {formatMetric(item.netR, activeUnit, activeCurrency)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--j-surface)] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            negative ? 'bg-[var(--j-error)]' : 'bg-[var(--j-success)]'
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </article>
        ))}
      </div>

      {/* Day of Week (Monday to Sunday) */}
      <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[var(--j-border)]">
          <div>
            <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
              Weekly rhythm
            </p>
            <h3 className="text-base font-bold text-[var(--j-text)]">
              Day-of-week performance
            </h3>
          </div>

          <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 py-2.5 flex items-center gap-4 shrink-0">
            <div>
              <p className="text-[11px] text-[var(--j-text-muted)]">
                {mostProfitableWeekday && mostProfitableWeekday.netR <= 0
                  ? 'Strongest relative day'
                  : 'Best day'}
              </p>
              <p className="font-display text-base font-bold text-[var(--j-text)]">
                {mostProfitableWeekday ? mostProfitableWeekday.fullLabel : '—'}
              </p>
            </div>
            {mostProfitableWeekday && (
              <div className="pl-4 border-l border-[var(--j-border)] font-mono tabular-nums text-right">
                <p
                  className={`text-base font-bold ${
                    mostProfitableWeekday.netR < 0
                      ? 'text-[var(--j-error)]'
                      : 'text-[var(--j-success)]'
                  }`}
                >
                  {formatMetric(mostProfitableWeekday.netR, activeUnit, activeCurrency)}
                </p>
                <p className="text-[11px] text-[var(--j-text-muted)]">
                  {mostProfitableWeekday.wins}W · {mostProfitableWeekday.losses}L ·{' '}
                  {Math.round(mostProfitableWeekday.winRate)}%
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {byWeekday.map((day) => {
            const pct = Math.min(100, (Math.abs(day.netR) / maxWeekdayAbs) * 100);
            const isTop =
              Boolean(mostProfitableWeekday) &&
              mostProfitableWeekday!.dayIndex === day.dayIndex &&
              day.netR > 0;
            const isNegative = day.netR < 0;
            const hasTrades = day.unitMatchedCount > 0;

            return (
              <div
                key={day.dayIndex}
                className={`rounded-xl border p-3.5 space-y-2 ${
                  isTop
                    ? 'border-[var(--j-success)]/35 bg-[var(--j-success-soft)]'
                    : 'border-[var(--j-border)] bg-[var(--j-surface)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-[var(--j-text)]">{day.fullLabel}</span>
                    {isTop && (
                      <span className="rounded-md bg-[var(--j-success-soft)] border border-[var(--j-success)]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--j-success)]">
                        Top
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-mono font-bold tabular-nums shrink-0 ${
                      !hasTrades
                        ? 'text-[var(--j-text-muted)]'
                        : isNegative
                        ? 'text-[var(--j-error)]'
                        : day.netR > 0
                        ? 'text-[var(--j-success)]'
                        : 'text-[var(--j-text-secondary)]'
                    }`}
                  >
                    {hasTrades ? formatMetric(day.netR, activeUnit, activeCurrency) : '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--j-text-muted)]">
                  <span>
                    <strong className="text-[var(--j-success)]">{day.wins}W</strong>
                    {' · '}
                    <strong className="text-[var(--j-error)]">{day.losses}L</strong>
                    {day.breakevens > 0 ? ` · ${day.breakevens}BE` : ''}
                  </span>
                  <span>
                    {day.executedCount > 0 ? `${Math.round(day.winRate)}% WR` : 'No trades'}
                  </span>
                </div>

                <div className="h-1.5 rounded-full bg-[var(--j-bg)] overflow-hidden">
                  {hasTrades && day.netR !== 0 && (
                    <div
                      className={`h-full rounded-full ${
                        isNegative ? 'bg-[var(--j-error)]' : 'bg-[var(--j-success)]'
                      }`}
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </article>

      {/* Recent Trade Outcomes */}
      <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--j-border)]">
          <div>
            <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
              Sequence
            </p>
            <h3 className="text-base font-bold text-[var(--j-text)]">Recent trade outcomes</h3>
          </div>
          <span className="text-xs text-[var(--j-text-muted)]">Tap any bar to inspect</span>
        </div>

        {recentTrades.length === 0 ? (
          <p className="py-10 text-center text-sm text-[var(--j-text-muted)]">
            Trade outcomes will appear here once trades are logged.
          </p>
        ) : (
          <div className="flex items-end gap-2 sm:gap-3 overflow-x-auto pb-2 min-h-[144px]">
            {recentTrades.map((t) => {
              const rVal = Number(t.r || 0);
              const heightPx = Math.max(10, Math.round((Math.abs(rVal) / maxRecentAbs) * 84));
              const isMissed = t.result === 'Missed';
              const isWin = !isMissed && (t.result === 'Win' || rVal > 0);
              const isLoss = !isMissed && (t.result === 'Loss' || rVal < 0);
              const barColor = isMissed
                ? 'bg-[var(--j-warning)]/40 border border-dashed border-[var(--j-warning)]'
                : isLoss
                ? 'bg-[var(--j-error)]'
                : isWin
                ? 'bg-[var(--j-success)]'
                : 'bg-[var(--j-text-muted)]';
              const textColor = isMissed
                ? 'text-[var(--j-warning)]'
                : isLoss
                ? 'text-[var(--j-error)]'
                : isWin
                ? 'text-[var(--j-success)]'
                : 'text-[var(--j-text-secondary)]';
              const formattedVal = formatTradePnL(t, settings?.defaultPnlUnit, settings?.currency);

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTrade(t)}
                  title={`${t.pair} · ${t.result} · ${formattedVal}`}
                  className="flex-1 min-w-[46px] flex flex-col items-center gap-1.5 group"
                >
                  <span className={`font-mono text-[10px] font-semibold tabular-nums ${textColor}`}>
                    {formattedVal}
                  </span>
                  <div className="h-[90px] flex items-end">
                    <div
                      className={`w-6 sm:w-7 rounded-t-md transition-opacity group-hover:opacity-80 ${barColor}`}
                      style={{ height: `${heightPx}px` }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold text-[var(--j-text)] truncate max-w-[56px]">
                    {t.pair}
                  </span>
                  <span className="font-mono text-[9px] text-[var(--j-text-muted)] tabular-nums">
                    {isMissed ? 'Missed' : formatDate(t.date, { day: 'numeric', month: 'short' })}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </article>
    </div>
  );
});

AnalyticsScreen.displayName = 'AnalyticsScreen';
