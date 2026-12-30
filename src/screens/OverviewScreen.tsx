import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookMarked,
  Copy,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { NoxIcon } from '../components/NoxIcon';
import { NoxReveal } from '../components/MotionPrimitives';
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
import type { QuoteItem } from '../data/quotes';
import {
  calculateMonthlyPnL,
  calculateStats,
  formatDate,
  formatMetric,
  formatTradePnL,
  getUnitLongLabel,
  getUnitShortLabel,
  isRJournal,
  type DailyGuardrailStatus,
  type JournalSummary,
  type MonthlyPnLPoint,
} from '../lib/calculations';
import type {
  JournalSettings,
  MetricUnit,
  PageId,
  SessionAlarm,
  Trade,
  TradingJournal,
} from '../types/journal';

interface OverviewScreenProps {
  journals: TradingJournal[];
  activeJournal: TradingJournal | null;
  journalSummaries: JournalSummary[];
  trades: Trade[];
  alarms: SessionAlarm[];
  settings?: JournalSettings;
  quote: QuoteItem;
  onNextQuote: () => void;
  onCopyQuote: () => void;
  onOpenLogTrade: () => void;
  onSelectJournal: (journalId: string) => void;
  onCreateJournal: () => void;
  onEditJournal: (journal: TradingJournal) => void;
  onDeleteJournal: (journal: TradingJournal) => void;
  onNavigate: (page: PageId) => void;
  onSelectTrade: (trade: Trade) => void;
  dailyGuardrail?: DailyGuardrailStatus;
  entranceReady?: boolean;
}

export const OverviewScreen: React.FC<OverviewScreenProps> = React.memo(
  ({
    journals,
    activeJournal,
    journalSummaries,
    trades,
    settings,
    quote,
    onNextQuote,
    onCopyQuote,
    onOpenLogTrade,
    onCreateJournal,
    onNavigate,
    onSelectTrade,
    dailyGuardrail,
  }) => {
    const [selectedUnit, setSelectedUnit] = useState<MetricUnit | undefined>(undefined);
    const activeIsRMode = isRJournal(activeJournal);

    const activeSummary = useMemo(
      () =>
        activeJournal
          ? journalSummaries.find((s) => s.journal.id === activeJournal.id) || null
          : null,
      [activeJournal, journalSummaries]
    );

    const stats = useMemo(
      () =>
        calculateStats(trades, {
          unit: selectedUnit,
          defaultUnit: activeIsRMode ? 'r' : settings?.defaultPnlUnit,
          defaultCurrency: activeJournal?.currency || settings?.currency || 'R',
        }),
      [
        trades,
        selectedUnit,
        activeIsRMode,
        activeJournal?.currency,
        settings?.defaultPnlUnit,
        settings?.currency,
      ]
    );

    const activeUnit = stats.primaryUnit;
    const activeCurrency = stats.primaryCurrency;
    const unitShort = getUnitShortLabel(activeUnit, activeCurrency);
    const unitFilter = stats.isMixedUnits ? activeUnit : undefined;

    const recentTrades = useMemo(
      () => [...trades].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3),
      [trades]
    );

    const monthlyPnL = useMemo(
      () => calculateMonthlyPnL(trades, 6, new Date(), unitFilter),
      [trades, unitFilter]
    );

    const sixMonthTotal = useMemo(
      () => Math.round(monthlyPnL.reduce((sum, m) => sum + m.netR, 0) * 100) / 100,
      [monthlyPnL]
    );

    const profitFactorLabel =
      stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2);

    if (journals.length === 0) {
      return (
        <section
          aria-label="Create your first journal"
          className="rounded-3xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] px-6 py-16 text-center flex flex-col items-center justify-center space-y-5"
        >
          <div className="h-12 w-12 rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] flex items-center justify-center text-[var(--j-accent)]">
            <BookMarked className="w-6 h-6" />
          </div>
          <div className="max-w-md space-y-2">
            <h2 className="font-display text-2xl font-bold text-[var(--j-text)]">
              Create your first trading journal
            </h2>
            <p className="text-sm text-[var(--j-text-secondary)] leading-relaxed">
              Track R-multiples or funded challenge accounts with clean, isolated analytics.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateJournal}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[var(--j-accent)] px-6 text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 active:scale-[0.98] transition"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Create journal</span>
          </button>
        </section>
      );
    }

    const heroValue =
      activeJournal && activeSummary
        ? activeIsRMode
          ? formatMetric(activeSummary.nativeNetPnL, 'r', 'R')
          : formatMetric(activeSummary.currentEquity, 'money', activeSummary.currency, {
              signed: false,
              decimals: activeSummary.currentEquity % 1 === 0 ? 0 : 2,
            })
        : formatMetric(stats.netR, activeUnit, activeCurrency);

    const heroTone =
      activeJournal && activeSummary
        ? activeIsRMode
          ? activeSummary.nativeNetPnL < 0
            ? 'text-[var(--j-error)]'
            : activeSummary.nativeNetPnL > 0
            ? 'text-[var(--j-success)]'
            : 'text-[var(--j-text)]'
          : 'text-[var(--j-text)]'
        : stats.netR < 0
        ? 'text-[var(--j-error)]'
        : stats.netR > 0
        ? 'text-[var(--j-success)]'
        : 'text-[var(--j-text)]';

    return (
      <div className="space-y-5">
        {/* Hero Card: Active Account Net + Primary Actions */}
        <section
          aria-label="Active workspace summary"
          className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--j-text-muted)]">
                <button
                  type="button"
                  onClick={() => onNavigate('journals')}
                  className="font-semibold text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition truncate"
                >
                  {activeJournal?.name || 'Overview'}
                </button>
                {activeJournal?.propFirm && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeJournal.propFirm}</span>
                  </>
                )}
                {activeSummary && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        activeSummary.statusLabel === 'Target Reached' ||
                        activeSummary.statusLabel === 'In Profit'
                          ? 'text-[var(--j-success)] font-medium'
                          : activeSummary.statusLabel === 'In Drawdown'
                          ? 'text-[var(--j-error)] font-medium'
                          : 'text-[var(--j-text-muted)]'
                      }
                    >
                      {activeSummary.statusLabel}
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className={`font-mono text-3xl sm:text-4xl font-bold tracking-tight tabular-nums ${heroTone}`}>
                  {heroValue}
                </h2>
                {activeSummary && !activeIsRMode && (
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      activeSummary.performanceTone === 'negative'
                        ? 'text-[var(--j-error)]'
                        : activeSummary.performanceTone === 'positive'
                        ? 'text-[var(--j-success)]'
                        : 'text-[var(--j-text-muted)]'
                    }`}
                  >
                    {activeSummary.hasMonetaryDelta
                      ? `${activeSummary.returnPct >= 0 ? '+' : ''}${activeSummary.returnPct.toFixed(1)}%`
                      : formatMetric(activeSummary.nativeNetPnL, activeSummary.nativeUnit, activeSummary.currency)}
                  </span>
                )}
              </div>
            </div>

            {stats.unitBreakdown.length > 1 && (
              <div
                role="group"
                aria-label="Select metrics unit"
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] p-1 self-start shrink-0"
              >
                {stats.unitBreakdown.map((u) => (
                  <button
                    key={u.unit}
                    type="button"
                    onClick={() => setSelectedUnit(u.unit)}
                    title={getUnitLongLabel(u.unit, u.currency)}
                    className={`min-h-[30px] rounded-lg px-2.5 text-xs font-semibold transition tabular-nums ${
                      u.unit === activeUnit
                        ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                        : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
                    }`}
                  >
                    {getUnitShortLabel(u.unit, u.currency)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {activeSummary && activeSummary.target > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs tabular-nums text-[var(--j-text-muted)]">
                <span>
                  Target{' '}
                  <strong className="font-mono text-[var(--j-text)]">
                    {activeSummary.isRMode
                      ? formatMetric(activeSummary.target, 'r', 'R', { signed: true })
                      : formatMetric(activeSummary.target, 'money', activeSummary.currency, {
                          signed: true,
                          decimals: activeSummary.target % 1 === 0 ? 0 : 2,
                        })}
                  </strong>
                </span>
                <span className="font-mono font-semibold text-[var(--j-text)]">
                  {activeSummary.targetHit
                    ? 'Reached'
                    : `${(activeSummary.targetProgressPct ?? 0).toFixed(0)}%`}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--j-surface)] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    activeSummary.currentTargetValue < 0
                      ? 'bg-[var(--j-error)]'
                      : 'bg-[var(--j-success)]'
                  }`}
                  style={{ width: `${Math.max(3, activeSummary.targetProgressPct ?? 0)}%` }}
                />
              </div>
            </div>
          )}

          {/* Compact 3-Stat Strip */}
          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--j-border)]">
            <div>
              <p className="text-[11px] text-[var(--j-text-muted)]">Win rate</p>
              <p className="mt-0.5 font-mono text-base sm:text-lg font-bold tabular-nums text-[var(--j-text)]">
                {stats.totalTrades > 0 ? `${Math.round(stats.winRate)}%` : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--j-text-muted)]">Profit factor</p>
              <p className="mt-0.5 font-mono text-base sm:text-lg font-bold tabular-nums text-[var(--j-text)]">
                {stats.totalTrades > 0 ? profitFactorLabel : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--j-text-muted)]">Trades</p>
              <p className="mt-0.5 font-mono text-base sm:text-lg font-bold tabular-nums text-[var(--j-text)]">
                {stats.totalTrades}
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenLogTrade}
              className="flex-1 sm:flex-initial min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--j-accent)] px-5 text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 active:scale-[0.98] transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Log trade</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="flex-1 sm:flex-initial min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-4 text-sm font-semibold text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition whitespace-nowrap"
            >
              <NoxIcon className="w-4 h-4" />
              <span>N.O.X</span>
            </button>
          </div>
        </section>

        {/* Daily Risk Guardrail Warning */}
        {dailyGuardrail?.hasAnyWarning && (
          <div
            role="alert"
            className={`rounded-2xl border px-4 py-3 flex items-start gap-3 text-xs ${
              dailyGuardrail.lossLimitHit || dailyGuardrail.tradeLimitHit
                ? 'border-[var(--j-error)]/40 bg-[var(--j-error-soft)] text-[var(--j-error)]'
                : 'border-[var(--j-warning)]/40 bg-[var(--j-warning-soft)] text-[var(--j-warning)]'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                {dailyGuardrail.lossLimitHit || dailyGuardrail.tradeLimitHit
                  ? 'Daily risk limit reached'
                  : 'Approaching daily risk limit'}
              </p>
              <p className="opacity-90 leading-relaxed tabular-nums">
                {[
                  dailyGuardrail.lossLimitHit
                    ? `Today's net R (${dailyGuardrail.todayNetR.toFixed(2)}R) hit your -${dailyGuardrail.maxLossR}R max loss.`
                    : dailyGuardrail.lossLimitNear
                    ? `Today's net R (${dailyGuardrail.todayNetR.toFixed(2)}R) is near your -${dailyGuardrail.maxLossR}R max loss.`
                    : null,
                  dailyGuardrail.tradeLimitHit
                    ? `Logged ${dailyGuardrail.todayTradesCount}/${dailyGuardrail.maxTrades} trades today — step back to protect discipline.`
                    : dailyGuardrail.tradeLimitNear
                    ? `Logged ${dailyGuardrail.todayTradesCount}/${dailyGuardrail.maxTrades} trades today — 1 remaining before your limit.`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
            </div>
          </div>
        )}

        {/* Monthly Net Bar Chart */}
        <NoxReveal delay={0.05}>
        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--j-border)]">
            <div>
              <p className="text-[11px] font-medium text-[var(--j-text-muted)] uppercase tracking-wider">
                Last 6 months
              </p>
              <h3 className="font-display text-base font-bold text-[var(--j-text)]">
                Monthly net ({unitShort})
              </h3>
            </div>
            <span
              className={`font-mono text-sm font-bold tabular-nums ${
                sixMonthTotal < 0
                  ? 'text-[var(--j-error)]'
                  : sixMonthTotal > 0
                  ? 'text-[var(--j-success)]'
                  : 'text-[var(--j-text-muted)]'
              }`}
            >
              {formatMetric(sixMonthTotal, activeUnit, activeCurrency)}
            </span>
          </div>

          {trades.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-center">
              <p className="text-xs text-[var(--j-text-muted)]">
                Log your first trade to see monthly net bars.
              </p>
            </div>
          ) : (
            <div className="mt-4 h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyPnL} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="var(--j-border)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--j-text-muted)', fontSize: 12 }}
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
                    cursor={{ fill: 'var(--j-surface)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0].payload as MonthlyPnLPoint;
                      return (
                        <div className="rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-elevated)] px-3 py-2 text-xs space-y-0.5 shadow-lg">
                          <p className="font-bold text-[var(--j-text)]">{point.fullLabel}</p>
                          <p
                            className={`font-mono font-bold tabular-nums ${
                              point.netR < 0 ? 'text-[var(--j-error)]' : 'text-[var(--j-success)]'
                            }`}
                          >
                            {formatMetric(point.netR, activeUnit, activeCurrency)}
                          </p>
                          <p className="text-[var(--j-text-muted)] tabular-nums">
                            {point.tradesCount} trades
                            {point.tradesCount > 0 ? ` · ${point.winRate}% WR` : ''}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="netR" radius={[6, 6, 0, 0]} maxBarSize={42} isAnimationActive={false}>
                    {monthlyPnL.map((entry) => (
                      <Cell
                        key={entry.monthKey}
                        fill={
                          entry.netR > 0
                            ? 'var(--j-success)'
                            : entry.netR < 0
                            ? 'var(--j-error)'
                            : 'var(--j-border-strong)'
                        }
                        fillOpacity={entry.tradesCount === 0 ? 0.3 : 0.9}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
        </NoxReveal>

        {/* Recent 3 Trades */}
        <NoxReveal delay={0.1}>
        <article className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--j-border)]">
            <h3 className="font-display text-base font-bold text-[var(--j-text)]">
              Recent trades
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('journal')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--j-accent)] hover:opacity-80 transition whitespace-nowrap"
            >
              <span>View all</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentTrades.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-xs text-[var(--j-text-muted)]">No trades recorded yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--j-border)]">
              {recentTrades.map((t) => {
                const outcomeColor =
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
                    className="w-full py-3 px-1 flex items-center justify-between gap-3 text-left hover:opacity-85 transition"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[var(--j-text)] truncate">
                        {t.pair}{' '}
                        <span className="text-xs font-normal text-[var(--j-text-muted)]">
                          · {t.direction}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--j-text-muted)] truncate tabular-nums">
                        {formatDate(t.date)} · {t.setup} · {t.session}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`font-mono text-sm font-bold tabular-nums ${outcomeColor}`}>
                        {formatTradePnL(
                          t,
                          settings?.defaultPnlUnit,
                          activeJournal?.currency || settings?.currency
                        )}
                      </p>
                      <p className="text-[11px] text-[var(--j-text-muted)]">{t.result}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </article>
        </NoxReveal>

        {/* Quiet Single-Line Discipline Quote */}
        <NoxReveal delay={0.14}>
        <footer className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-xs text-[var(--j-text-secondary)] italic truncate">
            “{quote.text}” <span className="not-italic text-[var(--j-text-muted)]">— {quote.source}</span>
          </p>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onCopyQuote}
              aria-label="Copy quote"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--j-text-muted)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)] transition"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onNextQuote}
              aria-label="Next quote"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--j-text-muted)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)] transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </footer>
        </NoxReveal>
      </div>
    );
  }
);

OverviewScreen.displayName = 'OverviewScreen';
