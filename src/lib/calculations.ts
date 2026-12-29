import type {
  JournalSettings,
  JournalStats,
  MetricUnit,
  Trade,
  TradingJournal,
  UnitStatsBreakdown,
} from '../types/journal';

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function localDateTime(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${isoDate(date)}T${hh}:${mm}`;
}

export function formatDate(
  isoString: string,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }
): string {
  if (!isoString) return '—';
  const normalized = isoString.length >= 10 ? `${isoString.slice(0, 10)}T12:00:00` : isoString;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString(undefined, options);
}

export function formatTime(isoString: string): string {
  if (!isoString || isoString.length < 16) return '';
  return isoString.slice(11, 16);
}

export function normalizeMetricUnit(raw: unknown, fallback: MetricUnit = 'r'): MetricUnit {
  if (raw === 'r' || raw === 'percent' || raw === 'money' || raw === 'value') {
    return raw;
  }
  return fallback;
}

export function isRCurrency(currency?: string | null): boolean {
  return String(currency || 'R').trim().toUpperCase() === 'R';
}

export function isRJournal(journal?: Pick<TradingJournal, 'currency' | 'startingBalance'> | null): boolean {
  if (!journal) return false;
  return isRCurrency(journal.currency) && Number(journal.startingBalance || 0) <= 0;
}

export function getUnitShortLabel(unit: MetricUnit = 'r', currency: string = 'R'): string {
  switch (unit) {
    case 'percent':
      return '%';
    case 'money': {
      const clean = (currency || 'R').trim() || 'R';
      return clean.toUpperCase() === 'R' ? 'R' : clean;
    }
    case 'value':
      return 'Val';
    case 'r':
    default:
      return 'R';
  }
}

export function getUnitLongLabel(unit: MetricUnit = 'r', currency: string = 'R'): string {
  switch (unit) {
    case 'percent':
      return 'Percentage (%)';
    case 'money': {
      const clean = (currency || 'R').trim() || 'R';
      return clean.toUpperCase() === 'R' ? 'Default (R · Risk/Reward)' : `Money (${clean})`;
    }
    case 'value':
      return 'Value / Points';
    case 'r':
    default:
      return 'R-Multiple (Ratio)';
  }
}

export function formatMetric(
  value: number | undefined | null,
  unit: MetricUnit = 'r',
  currency: string = 'R',
  opts?: { signed?: boolean; decimals?: number }
): string {
  const raw = Number(value || 0);
  const num = Object.is(raw, -0) || !Number.isFinite(raw) ? 0 : raw;
  const signed = opts?.signed ?? true;
  const decimals = opts?.decimals ?? 2;
  const sign = signed && num > 0 ? '+' : num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const curr = (currency || 'R').trim() || 'R';

  if (unit === 'money') {
    const formatted = abs.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    if (curr.toUpperCase() === 'R') {
      return `${sign}${formatted}R`;
    }
    return `${sign}${curr}${formatted}`;
  }

  const fixed = abs >= 1000
    ? abs.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : abs.toFixed(decimals);

  if (unit === 'percent') {
    return `${sign}${fixed}%`;
  }
  if (unit === 'value') {
    return `${sign}${fixed}`;
  }
  return `${sign}${fixed}R`;
}

export function formatR(value: number | undefined | null): string {
  return formatMetric(value, 'r', '$', { signed: true, decimals: 2 });
}

export function formatRisk(
  value: number | undefined | null,
  unit: MetricUnit = 'r',
  currency: string = '$'
): string {
  return formatMetric(Math.abs(Number(value || 0)), unit, currency, {
    signed: false,
    decimals: 2,
  });
}

export function formatTradePnL(
  trade: Pick<Trade, 'r' | 'pnlUnit' | 'currency'>,
  fallbackUnit: MetricUnit = 'r',
  fallbackCurrency: string = '$'
): string {
  return formatMetric(
    trade.r,
    trade.pnlUnit || fallbackUnit,
    trade.currency || fallbackCurrency,
    { signed: true, decimals: 2 }
  );
}

export function formatTradeRisk(
  trade: Pick<Trade, 'risk' | 'riskUnit' | 'currency'>,
  fallbackUnit: MetricUnit = 'r',
  fallbackCurrency: string = '$'
): string {
  return formatRisk(
    trade.risk,
    trade.riskUnit || fallbackUnit,
    trade.currency || fallbackCurrency
  );
}

export interface CalculateStatsOptions {
  unit?: MetricUnit;
  defaultUnit?: MetricUnit;
  defaultCurrency?: string;
}

export function calculateStats(
  trades: Trade[],
  options?: CalculateStatsOptions
): JournalStats {
  const missed = trades.filter((t) => t.result === 'Missed');
  const executed = trades.filter((t) => t.result !== 'Missed');

  const wins = executed.filter((t) => t.result === 'Win');
  const losses = executed.filter((t) => t.result === 'Loss');
  const breakevens = executed.filter((t) => t.result === 'BE');

  const defaultCurrency = (options?.defaultCurrency || 'R').trim() || 'R';
  const defaultUnit = options?.defaultUnit || 'r';

  // Group executed trades by pnlUnit to keep numeric rollups mathematically pure
  const unitMap = new Map<MetricUnit, { currency: string; trades: Trade[] }>();
  for (const t of executed) {
    const unit = normalizeMetricUnit(t.pnlUnit, 'r');
    const existing = unitMap.get(unit);
    if (existing) {
      existing.trades.push(t);
      if (unit === 'money' && t.currency) {
        existing.currency = t.currency;
      }
    } else {
      unitMap.set(unit, {
        currency: t.currency || defaultCurrency,
        trades: [t],
      });
    }
  }

  const unitBreakdown: UnitStatsBreakdown[] = Array.from(unitMap.entries())
    .map(([unit, group]) => {
      let net = 0;
      let grossWin = 0;
      let grossLoss = 0;
      for (const t of group.trades) {
        const val = Number(t.r || 0);
        net += val;
        if (t.result === 'Win' && val > 0) grossWin += val;
        else if (t.result === 'Loss' && val < 0) grossLoss += Math.abs(val);
        else if (val > 0) grossWin += val;
        else if (val < 0) grossLoss += Math.abs(val);
      }
      return {
        unit,
        currency: group.currency,
        count: group.trades.length,
        net,
        grossWin,
        grossLoss,
      };
    })
    .sort((a, b) => b.count - a.count);

  const isMixedUnits = unitBreakdown.length > 1;
  const requestedUnit = options?.unit;
  const primaryUnit: MetricUnit =
    requestedUnit && unitMap.has(requestedUnit)
      ? requestedUnit
      : unitBreakdown.find((b) => b.unit === defaultUnit)?.unit ||
        unitBreakdown[0]?.unit ||
        requestedUnit ||
        defaultUnit;

  const primaryCurrency = unitMap.get(primaryUnit)?.currency || defaultCurrency;
  const unitTrades =
    isMixedUnits && unitMap.has(primaryUnit)
      ? unitMap.get(primaryUnit)!.trades
      : executed;

  const unitWins = unitTrades.filter((t) => t.result === 'Win');
  const unitLosses = unitTrades.filter((t) => t.result === 'Loss');

  const netR = unitTrades.reduce((sum, t) => sum + Number(t.r || 0), 0);
  const totalTrades = executed.length;
  const unitTradeCount = unitTrades.length;

  const winRate = totalTrades > 0 ? (wins.length / totalTrades) * 100 : 0;
  const expectancy = unitTradeCount > 0 ? netR / unitTradeCount : 0;

  const grossWin = unitWins.reduce((sum, t) => sum + Math.max(0, Number(t.r || 0)), 0);
  const grossLoss = Math.abs(unitLosses.reduce((sum, t) => sum + Math.min(0, Number(t.r || 0)), 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;

  const avgWinner =
    unitWins.length > 0
      ? unitWins.reduce((sum, t) => sum + Number(t.r || 0), 0) / unitWins.length
      : 0;
  const avgLoser =
    unitLosses.length > 0
      ? unitLosses.reduce((sum, t) => sum + Number(t.r || 0), 0) / unitLosses.length
      : 0;

  const missedOpportunityR = missed.reduce((sum, t) => sum + Number(t.r || 0), 0);

  const sessionMap = new Map<string, number>();
  for (const t of unitTrades) {
    const key = t.session || 'Other';
    sessionMap.set(key, (sessionMap.get(key) || 0) + Number(t.r || 0));
  }

  let bestSession: { name: string; netR: number } | null = null;
  for (const [name, sessionR] of sessionMap.entries()) {
    if (!bestSession || sessionR > bestSession.netR) {
      bestSession = { name, netR: sessionR };
    }
  }

  // Chronological drawdown & best/worst trade within primary unit
  const orderedUnit = [...unitTrades].sort((a, b) => a.date.localeCompare(b.date));
  let peak = 0;
  let equity = 0;
  let maxDrawdownR = 0;
  let bestTradeR = 0;
  let worstTradeR = 0;

  for (let i = 0; i < orderedUnit.length; i++) {
    const rVal = Number(orderedUnit[i].r || 0);
    if (i === 0 || rVal > bestTradeR) bestTradeR = rVal;
    if (i === 0 || rVal < worstTradeR) worstTradeR = rVal;

    equity += rVal;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdownR) maxDrawdownR = dd;
  }

  // Chronological streaks across all executed trades (Missed trades do not break or extend execution streaks)
  const orderedExecuted = [...executed].sort((a, b) => a.date.localeCompare(b.date));
  let bestWinStreak = 0;
  let runningWinStreak = 0;
  let currentType: 'Win' | 'Loss' | 'None' = 'None';
  let currentCount = 0;

  for (let i = 0; i < orderedExecuted.length; i++) {
    const t = orderedExecuted[i];
    if (t.result === 'Win') {
      runningWinStreak += 1;
      if (runningWinStreak > bestWinStreak) bestWinStreak = runningWinStreak;
      currentCount = currentType === 'Win' ? currentCount + 1 : 1;
      currentType = 'Win';
    } else if (t.result === 'Loss') {
      runningWinStreak = 0;
      currentCount = currentType === 'Loss' ? currentCount + 1 : 1;
      currentType = 'Loss';
    } else {
      runningWinStreak = 0;
      currentType = 'None';
      currentCount = 0;
    }
  }

  return {
    totalTrades,
    allLoggedCount: trades.length,
    wins,
    losses,
    breakevens,
    missed,
    missedOpportunityR,
    primaryUnit,
    primaryCurrency,
    isMixedUnits,
    unitBreakdown,
    netR,
    winRate,
    expectancy,
    profitFactor,
    avgWinner,
    avgLoser,
    grossWin,
    grossLoss,
    bestSession,
    maxDrawdownR: Math.round(maxDrawdownR * 100) / 100,
    bestTradeR,
    worstTradeR,
    currentStreak: { type: currentType, count: currentCount },
    bestWinStreak,
  };
}

export interface GroupPerformance {
  label: string;
  netR: number;
  count: number;
  wins: number;
  losses: number;
  winRate: number;
}

export function groupPerformance(
  trades: Trade[],
  key: 'setup' | 'session' | 'direction',
  unitFilter?: MetricUnit
): GroupPerformance[] {
  const map = new Map<string, { netR: number; count: number; wins: number; losses: number }>();

  for (const t of trades) {
    if (t.result === 'Missed') continue;
    if (unitFilter && normalizeMetricUnit(t.pnlUnit, 'r') !== unitFilter) continue;
    const label = String(t[key] || 'Unspecified');
    const prev = map.get(label) || { netR: 0, count: 0, wins: 0, losses: 0 };
    map.set(label, {
      netR: prev.netR + Number(t.r || 0),
      count: prev.count + 1,
      wins: prev.wins + (t.result === 'Win' ? 1 : 0),
      losses: prev.losses + (t.result === 'Loss' ? 1 : 0),
    });
  }

  return Array.from(map.entries())
    .map(([label, data]) => ({
      label,
      netR: data.netR,
      count: data.count,
      wins: data.wins,
      losses: data.losses,
      winRate: data.count > 0 ? (data.wins / data.count) * 100 : 0,
    }))
    .sort((a, b) => b.netR - a.netR);
}

export function groupPerformanceByTag(
  trades: Trade[],
  unitFilter?: MetricUnit
): GroupPerformance[] {
  const map = new Map<string, { netR: number; count: number; wins: number; losses: number }>();

  for (const t of trades) {
    if (t.result === 'Missed') continue;
    if (unitFilter && normalizeMetricUnit(t.pnlUnit, 'r') !== unitFilter) continue;
    const tags = Array.isArray(t.tags) ? t.tags : [];
    for (const rawTag of tags) {
      const label = rawTag.trim();
      if (!label) continue;
      const prev = map.get(label) || { netR: 0, count: 0, wins: 0, losses: 0 };
      map.set(label, {
        netR: prev.netR + Number(t.r || 0),
        count: prev.count + 1,
        wins: prev.wins + (t.result === 'Win' ? 1 : 0),
        losses: prev.losses + (t.result === 'Loss' ? 1 : 0),
      });
    }
  }

  return Array.from(map.entries())
    .map(([label, data]) => ({
      label,
      netR: data.netR,
      count: data.count,
      wins: data.wins,
      losses: data.losses,
      winRate: data.count > 0 ? (data.wins / data.count) * 100 : 0,
    }))
    .sort((a, b) => b.netR - a.netR);
}

export interface WeekdayPerformance {
  dayIndex: number; // 0 = Monday ... 6 = Sunday
  shortLabel: string; // 'Mon' ... 'Sun'
  fullLabel: string; // 'Monday' ... 'Sunday'
  wins: number;
  losses: number;
  breakevens: number;
  missed: number;
  executedCount: number;
  winRate: number;
  netR: number;
  grossWin: number;
  grossLoss: number;
  unitMatchedCount: number;
}

const WEEKDAY_META: ReadonlyArray<{ shortLabel: string; fullLabel: string }> = [
  { shortLabel: 'Mon', fullLabel: 'Monday' },
  { shortLabel: 'Tue', fullLabel: 'Tuesday' },
  { shortLabel: 'Wed', fullLabel: 'Wednesday' },
  { shortLabel: 'Thu', fullLabel: 'Thursday' },
  { shortLabel: 'Fri', fullLabel: 'Friday' },
  { shortLabel: 'Sat', fullLabel: 'Saturday' },
  { shortLabel: 'Sun', fullLabel: 'Sunday' },
];

export function groupPerformanceByWeekday(
  trades: Trade[],
  unitFilter?: MetricUnit
): WeekdayPerformance[] {
  const buckets: WeekdayPerformance[] = WEEKDAY_META.map((meta, dayIndex) => ({
    dayIndex,
    shortLabel: meta.shortLabel,
    fullLabel: meta.fullLabel,
    wins: 0,
    losses: 0,
    breakevens: 0,
    missed: 0,
    executedCount: 0,
    winRate: 0,
    netR: 0,
    grossWin: 0,
    grossLoss: 0,
    unitMatchedCount: 0,
  }));

  for (const t of trades) {
    if (!t.date) continue;
    const normalized = t.date.length >= 10 ? `${t.date.slice(0, 10)}T12:00:00` : t.date;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) continue;

    const dayIndex = (parsed.getDay() + 6) % 7;
    const bucket = buckets[dayIndex];
    if (!bucket) continue;

    if (t.result === 'Missed') {
      bucket.missed += 1;
      continue;
    }

    bucket.executedCount += 1;
    if (t.result === 'Win') bucket.wins += 1;
    else if (t.result === 'Loss') bucket.losses += 1;
    else bucket.breakevens += 1;

    if (!unitFilter || normalizeMetricUnit(t.pnlUnit, 'r') === unitFilter) {
      const val = Number(t.r || 0);
      bucket.unitMatchedCount += 1;
      bucket.netR += val;
      if (t.result === 'Win' && val > 0) bucket.grossWin += val;
      else if (t.result === 'Loss' && val < 0) bucket.grossLoss += Math.abs(val);
      else if (val > 0) bucket.grossWin += val;
      else if (val < 0) bucket.grossLoss += Math.abs(val);
    }
  }

  for (const b of buckets) {
    b.winRate = b.executedCount > 0 ? (b.wins / b.executedCount) * 100 : 0;
    b.netR = Math.round(b.netR * 100) / 100;
    b.grossWin = Math.round(b.grossWin * 100) / 100;
    b.grossLoss = Math.round(b.grossLoss * 100) / 100;
  }

  return buckets;
}

export function getMostProfitableWeekday(
  weekdays: WeekdayPerformance[]
): WeekdayPerformance | null {
  let best: WeekdayPerformance | null = null;
  for (const day of weekdays) {
    if (day.unitMatchedCount === 0) continue;
    if (
      !best ||
      day.netR > best.netR ||
      (day.netR === best.netR &&
        (day.winRate > best.winRate ||
          (day.winRate === best.winRate && day.wins > best.wins)))
    ) {
      best = day;
    }
  }
  return best;
}

export function getAllTradeTags(trades: Trade[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of trades) {
    for (const rawTag of t.tags || []) {
      const tag = rawTag.trim();
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * Computes a fuzzy match score between a query and a target string.
 * Returns 0 if no match; higher positive scores represent stronger matches.
 */
function fuzzyFieldScore(query: string, target: string): number {
  if (!target) return 0;
  const q = query.toLowerCase().trim();
  const t = target.toLowerCase();
  if (!q) return 1;

  // Exact full or substring match gets highest priority
  if (t === q) return 120;
  if (t.startsWith(q)) return 100;
  const subIdx = t.indexOf(q);
  if (subIdx !== -1) return 85 - Math.min(25, subIdx * 0.5);

  // Word-by-word token match (handles multi-word queries like "eur rev")
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    let tokenSum = 0;
    for (const tok of tokens) {
      const s = fuzzyFieldScore(tok, t);
      if (s === 0) return 0;
      tokenSum += s;
    }
    return tokenSum / tokens.length;
  }

  // Sequential fuzzy character subsequence match with gap penalty
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  let firstMatchIdx = -1;

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (firstMatchIdx === -1) firstMatchIdx = ti;
      consecutive += 1;
      score += 8 + consecutive * 4;
      qi += 1;
    } else {
      consecutive = 0;
    }
  }

  if (qi < q.length) {
    // Allow 1-char typo tolerance for queries >= 4 chars via bigram similarity
    if (q.length >= 4) {
      let matches = 0;
      const bigrams = new Set<string>();
      for (let i = 0; i < q.length - 1; i++) bigrams.add(q.slice(i, i + 2));
      for (const bg of bigrams) {
        if (t.includes(bg)) matches++;
      }
      const ratio = matches / Math.max(1, bigrams.size);
      if (ratio >= 0.6) return Math.round(ratio * 45);
    }
    return 0;
  }

  const lengthPenalty = (t.length - q.length) * 0.2;
  return Math.max(10, score - lengthPenalty - firstMatchIdx * 0.3);
}

/**
 * Real-time fuzzy search across symbol, setup, notes, model, session, and custom values.
 */
export function fuzzySearchTrades(trades: Trade[], query: string): Trade[] {
  const q = query.trim();
  if (!q) {
    return [...trades].sort((a, b) => b.date.localeCompare(a.date));
  }

  const scored: { trade: Trade; score: number }[] = [];

  for (const trade of trades) {
    const customText = Object.values(trade.custom || {})
      .map((v) => (typeof v === 'object' && v !== null ? `${v.text || ''} ${v.number || ''}` : String(v || '')))
      .join(' ');

    const tagsText = Array.isArray(trade.tags) ? trade.tags.join(' ') : '';
    const symbolScore = fuzzyFieldScore(q, trade.pair) * 1.4;
    const setupScore = fuzzyFieldScore(q, trade.setup) * 1.2;
    const notesScore = fuzzyFieldScore(q, trade.notes) * 1.05;
    const modelScore = fuzzyFieldScore(q, trade.model) * 1.1;
    const tagScore = fuzzyFieldScore(q, tagsText) * 1.15;
    const sessionScore = fuzzyFieldScore(q, trade.session) * 0.9;
    const customScore = fuzzyFieldScore(q, customText) * 0.85;

    const best = Math.max(
      symbolScore,
      setupScore,
      notesScore,
      modelScore,
      tagScore,
      sessionScore,
      customScore
    );

    if (best > 0) {
      scored.push({ trade, score: best });
    }
  }

  return scored
    .sort((a, b) => {
      if (Math.abs(b.score - a.score) > 12) return b.score - a.score;
      return b.trade.date.localeCompare(a.trade.date);
    })
    .map((x) => x.trade);
}

export interface MonthlyPnLPoint {
  monthKey: string; // YYYY-MM
  label: string; // Short month e.g. Nov
  fullLabel: string; // e.g. November 2026
  netR: number;
  cumulativeR: number;
  tradesCount: number;
  winsCount: number;
  winRate: number;
}

export function calculateMonthlyPnL(
  trades: Trade[],
  monthsCount: number = 6,
  referenceDate: Date = new Date(),
  unitFilter?: MetricUnit
): MonthlyPnLPoint[] {
  const buckets: {
    monthKey: string;
    label: string;
    fullLabel: string;
    netR: number;
    tradesCount: number;
    winsCount: number;
  }[] = [];

  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    buckets.push({
      monthKey: `${yyyy}-${mm}`,
      label: d.toLocaleDateString(undefined, { month: 'short' }),
      fullLabel: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      netR: 0,
      tradesCount: 0,
      winsCount: 0,
    });
  }

  const bucketMap = new Map(buckets.map((b) => [b.monthKey, b]));

  for (const t of trades) {
    if (t.result === 'Missed') continue;
    if (unitFilter && normalizeMetricUnit(t.pnlUnit, 'r') !== unitFilter) continue;
    const key = (t.date || '').slice(0, 7);
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    bucket.netR += Number(t.r || 0);
    bucket.tradesCount += 1;
    if (t.result === 'Win') bucket.winsCount += 1;
  }

  let running = 0;
  return buckets.map((b) => {
    const roundedNet = Math.round(b.netR * 100) / 100;
    running = Math.round((running + roundedNet) * 100) / 100;
    return {
      monthKey: b.monthKey,
      label: b.label,
      fullLabel: b.fullLabel,
      netR: roundedNet,
      cumulativeR: running,
      tradesCount: b.tradesCount,
      winsCount: b.winsCount,
      winRate: b.tradesCount > 0 ? Math.round((b.winsCount / b.tradesCount) * 100) : 0,
    };
  });
}

export type JournalAccountStatus =
  | 'Target Reached'
  | 'In Profit'
  | 'In Drawdown'
  | 'Breakeven'
  | 'Active';

export interface JournalSummary {
  journal: TradingJournal;
  isRMode: boolean;
  hasStartingBalance: boolean;
  tradesCount: number;
  executedCount: number;
  missedCount: number;
  winRate: number | null;
  currentEquity: number;
  netMoneyDelta: number;
  hasMonetaryDelta: boolean;
  returnPct: number;
  target: number;
  targetEquity: number | null;
  currentTargetValue: number;
  targetProgressPct: number | null;
  remainingToTarget: number | null;
  targetHit: boolean;
  statusLabel: JournalAccountStatus;
  nativeNetPnL: number;
  nativeUnit: MetricUnit;
  currency: string;
  performanceTone: 'positive' | 'negative' | 'neutral';
  stats: JournalStats;
}

export function calculateJournalSummary(
  journal: TradingJournal,
  allTrades: Trade[],
  settings?: JournalSettings
): JournalSummary {
  const currency = (journal.currency || settings?.currency || 'R').trim() || 'R';
  const isRMode = isRCurrency(currency) && Number(journal.startingBalance || 0) <= 0;
  const hasStartingBalance = !isRMode && Number(journal.startingBalance || 0) > 0;
  const journalTrades = allTrades.filter((t) => t.journalId === journal.id);
  const stats = calculateStats(journalTrades, {
    defaultUnit: isRMode ? 'r' : settings?.defaultPnlUnit,
    defaultCurrency: currency,
  });

  let netMoneyDelta = 0;
  let hasMonetaryDelta = false;

  if (!isRMode) {
    for (const t of journalTrades) {
      if (t.result === 'Missed') continue;
      const val = Number(t.r || 0);
      const pUnit = normalizeMetricUnit(t.pnlUnit, 'r');
      const rUnit = normalizeMetricUnit(t.riskUnit, 'r');

      if (pUnit === 'money') {
        netMoneyDelta += val;
        hasMonetaryDelta = true;
      } else if (pUnit === 'percent') {
        netMoneyDelta += journal.startingBalance * (val / 100);
        hasMonetaryDelta = true;
      } else if (pUnit === 'r' && rUnit === 'money' && Number(t.risk || 0) > 0) {
        netMoneyDelta += val * Number(t.risk || 0);
        hasMonetaryDelta = true;
      } else if (pUnit === 'r' && rUnit === 'percent' && Number(t.risk || 0) > 0) {
        netMoneyDelta += journal.startingBalance * (Number(t.risk || 0) / 100) * val;
        hasMonetaryDelta = true;
      }
    }
  }

  const roundedDelta = Math.round(netMoneyDelta * 100) / 100;
  const currentEquity = hasStartingBalance
    ? Math.round((journal.startingBalance + roundedDelta) * 100) / 100
    : 0;
  const returnPct =
    hasStartingBalance && journal.startingBalance > 0
      ? (roundedDelta / journal.startingBalance) * 100
      : 0;

  const toneSignal = !isRMode && hasMonetaryDelta ? roundedDelta : stats.netR;
  const performanceTone: JournalSummary['performanceTone'] =
    toneSignal > 0 ? 'positive' : toneSignal < 0 ? 'negative' : 'neutral';

  const target = Math.max(0, Math.round(Number(journal.target || 0) * 100) / 100);
  const currentTargetValue = isRMode
    ? Math.round(stats.netR * 100) / 100
    : hasMonetaryDelta
    ? roundedDelta
    : 0;
  const targetHit = target > 0 && currentTargetValue >= target;
  const targetProgressPct =
    target > 0
      ? Math.max(0, Math.min(100, Math.round((currentTargetValue / target) * 1000) / 10))
      : null;
  const remainingToTarget =
    target > 0 ? Math.max(0, Math.round((target - currentTargetValue) * 100) / 100) : null;
  const targetEquity =
    hasStartingBalance && target > 0
      ? Math.round((journal.startingBalance + target) * 100) / 100
      : null;

  const statusLabel: JournalAccountStatus = targetHit
    ? 'Target Reached'
    : performanceTone === 'positive'
    ? 'In Profit'
    : performanceTone === 'negative'
    ? 'In Drawdown'
    : stats.totalTrades > 0
    ? 'Breakeven'
    : 'Active';

  return {
    journal,
    isRMode,
    hasStartingBalance,
    tradesCount: journalTrades.length,
    executedCount: stats.totalTrades,
    missedCount: stats.missed.length,
    winRate: stats.totalTrades > 0 ? stats.winRate : null,
    currentEquity,
    netMoneyDelta: roundedDelta,
    hasMonetaryDelta,
    returnPct,
    target,
    targetEquity,
    currentTargetValue,
    targetProgressPct,
    remainingToTarget,
    targetHit,
    statusLabel,
    nativeNetPnL: stats.netR,
    nativeUnit: isRMode ? 'r' : stats.primaryUnit,
    currency,
    performanceTone,
    stats,
  };
}

export interface DailyGuardrailStatus {
  todayIso: string;
  todayTradesCount: number;
  todayNetR: number;
  maxLossR: number;
  maxTrades: number;
  lossLimitHit: boolean;
  lossLimitNear: boolean;
  tradeLimitHit: boolean;
  tradeLimitNear: boolean;
  hasAnyWarning: boolean;
}

export function calculateDailyGuardrailStatus(
  trades: Trade[],
  settings?: JournalSettings,
  dateIso: string = isoDate()
): DailyGuardrailStatus {
  const maxLossR = Math.max(0, Number(settings?.dailyMaxLossR || 0));
  const maxTrades = Math.max(0, Math.round(Number(settings?.dailyMaxTrades || 0)));

  const todayExecuted = trades.filter(
    (t) => t.date && t.date.slice(0, 10) === dateIso && t.result !== 'Missed'
  );
  const todayTradesCount = todayExecuted.length;
  const todayNetR =
    Math.round(
      todayExecuted.reduce((acc, t) => {
        if ((t.pnlUnit || 'r') !== 'r') return acc;
        return acc + Number(t.r || 0);
      }, 0) * 100
    ) / 100;

  const lossLimitHit = maxLossR > 0 && todayNetR <= -maxLossR;
  const lossLimitNear = maxLossR > 0 && !lossLimitHit && todayNetR <= -maxLossR * 0.7;
  const tradeLimitHit = maxTrades > 0 && todayTradesCount >= maxTrades;
  const tradeLimitNear =
    maxTrades > 0 && !tradeLimitHit && todayTradesCount === Math.max(1, maxTrades - 1);

  return {
    todayIso: dateIso,
    todayTradesCount,
    todayNetR,
    maxLossR,
    maxTrades,
    lossLimitHit,
    lossLimitNear,
    tradeLimitHit,
    tradeLimitNear,
    hasAnyWarning: lossLimitHit || lossLimitNear || tradeLimitHit || tradeLimitNear,
  };
}

export interface ChecklistAdherenceSummary {
  scoredTradesCount: number;
  averagePct: number;
  highAdherenceCount: number;
  highAdherenceWinRate: number | null;
  lowAdherenceCount: number;
  lowAdherenceWinRate: number | null;
}

export function calculateChecklistAdherenceSummary(trades: Trade[]): ChecklistAdherenceSummary {
  const scored = trades.filter(
    (t) =>
      t.result !== 'Missed' &&
      typeof t.checklistTotal === 'number' &&
      t.checklistTotal > 0 &&
      typeof t.checklistScore === 'number'
  );

  if (scored.length === 0) {
    return {
      scoredTradesCount: 0,
      averagePct: 0,
      highAdherenceCount: 0,
      highAdherenceWinRate: null,
      lowAdherenceCount: 0,
      lowAdherenceWinRate: null,
    };
  }

  let totalPct = 0;
  const high: Trade[] = [];
  const low: Trade[] = [];

  for (const t of scored) {
    const ratio = Math.min(1, Math.max(0, (t.checklistScore || 0) / (t.checklistTotal || 1)));
    totalPct += ratio * 100;
    if (ratio >= 0.8) high.push(t);
    else low.push(t);
  }

  const winRate = (list: Trade[]): number | null => {
    const decisive = list.filter((t) => t.result === 'Win' || t.result === 'Loss');
    if (decisive.length === 0) return null;
    const wins = decisive.filter((t) => t.result === 'Win').length;
    return Math.round((wins / decisive.length) * 100);
  };

  return {
    scoredTradesCount: scored.length,
    averagePct: Math.round(totalPct / scored.length),
    highAdherenceCount: high.length,
    highAdherenceWinRate: winRate(high),
    lowAdherenceCount: low.length,
    lowAdherenceWinRate: winRate(low),
  };
}


