import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Send, X } from 'lucide-react';
import type { DailyGuardrailStatus } from '../lib/calculations';
import type { MetricUnit } from '../types/journal';

export interface SizerPreset {
  id: string;
  label: string;
  shortLabel: string;
  pipSize: number;
  pipValuePerLot: number;
  unitLabel: 'lots' | 'units';
  pricePlaceholder: string;
  slPlaceholder: string;
}

export const SIZER_PRESETS: ReadonlyArray<SizerPreset> = [
  {
    id: 'fx-major',
    label: 'FX Major (EURUSD, GBPUSD…)',
    shortLabel: 'FX',
    pipSize: 0.0001,
    pipValuePerLot: 10,
    unitLabel: 'lots',
    pricePlaceholder: '1.0850',
    slPlaceholder: '1.0830',
  },
  {
    id: 'fx-jpy',
    label: 'JPY Pair (USDJPY, GBPJPY…)',
    shortLabel: 'JPY',
    pipSize: 0.01,
    pipValuePerLot: 6.7,
    unitLabel: 'lots',
    pricePlaceholder: '154.50',
    slPlaceholder: '154.20',
  },
  {
    id: 'gold',
    label: 'Gold (XAUUSD)',
    shortLabel: 'Gold',
    pipSize: 0.1,
    pipValuePerLot: 10,
    unitLabel: 'lots',
    pricePlaceholder: '2650.0',
    slPlaceholder: '2645.0',
  },
  {
    id: 'indices',
    label: 'Indices (NAS100, US30, SPX)',
    shortLabel: 'Index',
    pipSize: 1,
    pipValuePerLot: 1,
    unitLabel: 'units',
    pricePlaceholder: '21200',
    slPlaceholder: '21160',
  },
  {
    id: 'crypto',
    label: 'Crypto (BTCUSD, ETHUSD)',
    shortLabel: 'Crypto',
    pipSize: 1,
    pipValuePerLot: 1,
    unitLabel: 'units',
    pricePlaceholder: '96000',
    slPlaceholder: '95400',
  },
];

const RISK_PCT_CHIPS = [0.25, 0.5, 1, 2];
const STORAGE_KEY = 'nox_risk_calc_v1';

interface SavedCalcState {
  balance?: string;
  riskPct?: string;
  stopPips?: string;
  presetId?: string;
  pipValue?: string;
  pipSize?: string;
  mode?: 'pips' | 'price';
  riskInputMode?: 'percent' | 'money';
  riskMoney?: string;
}

function loadSaved(): SavedCalcState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function saveState(state: SavedCalcState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function detectPresetIdFromPair(pair?: string): string | null {
  const p = String(pair || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!p) return null;
  if (p.includes('XAU') || p.includes('GOLD')) return 'gold';
  if (p.includes('JPY')) return 'fx-jpy';
  if (/(NAS|US30|SPX|SP500|GER|DAX|NDX|DJ|US500|UK100|FTSE|HK50|WS30)/.test(p)) return 'indices';
  if (/(BTC|ETH|SOL|XRP|DOGE|BNB|ADA|AVAX|LINK)/.test(p)) return 'crypto';
  if (/(EUR|GBP|AUD|NZD|USD|CAD|CHF){2}/.test(p)) return 'fx-major';
  return null;
}

function formatMoney(amount: number, currencySymbol: string): string {
  const clean = Number.isFinite(amount) ? amount : 0;
  const formatted = Math.abs(clean).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${clean < 0 ? '-' : ''}${currencySymbol}${formatted}`;
}

export interface AppliedRiskPayload {
  riskValue: string;
  riskUnit: MetricUnit;
  pair?: string;
  direction?: 'Long' | 'Short';
  summaryText: string;
}

export interface PositionSizerProps {
  /** Initial account balance (e.g. from active journal equity or starting balance) */
  initialBalance?: number;
  /** Currency symbol (defaults to '$') */
  currency?: string;
  /** Optional pair prefill (e.g. from TradeModal) */
  pair?: string;
  /** Optional daily guardrail status for live safety alerts */
  dailyGuardrail?: DailyGuardrailStatus;
  /** Show compact header with close button (used inside N.O.X floating sheet) */
  title?: string;
  onClose?: () => void;
  /** Called in TradeModal to apply computed risk directly to the trade form */
  onApplyRisk?: (payload: AppliedRiskPayload) => void;
  /** Called in N.O.X to send the sizing plan straight into chat for a sanity check */
  onSendToNox?: (prompt: string) => void;
}

export const PositionSizer: React.FC<PositionSizerProps> = ({
  initialBalance,
  currency = '$',
  pair: externalPair,
  dailyGuardrail,
  title,
  onClose,
  onApplyRisk,
  onSendToNox,
}) => {
  const currencySymbol = currency && currency.toUpperCase() !== 'R' ? currency : '$';
  const saved = useMemo(() => loadSaved(), []);

  const [mode, setMode] = useState<'pips' | 'price'>(saved.mode === 'price' ? 'price' : 'pips');
  const [riskInputMode, setRiskInputMode] = useState<'percent' | 'money'>(
    saved.riskInputMode === 'money' ? 'money' : 'percent'
  );
  const [pairInput, setPairInput] = useState<string>(externalPair || '');
  const [presetId, setPresetId] = useState<string>(() => {
    const detected = detectPresetIdFromPair(externalPair);
    if (detected) return detected;
    if (saved.presetId && SIZER_PRESETS.some((p) => p.id === saved.presetId)) return saved.presetId;
    return 'fx-major';
  });

  const activePreset = useMemo(
    () => SIZER_PRESETS.find((p) => p.id === presetId) || SIZER_PRESETS[0],
    [presetId]
  );

  const [balance, setBalance] = useState<string>(() => {
    if (typeof initialBalance === 'number' && initialBalance > 0) {
      return String(Math.round(initialBalance * 100) / 100);
    }
    return saved.balance || '10000';
  });
  const [riskPct, setRiskPct] = useState<string>(saved.riskPct || '1');
  const [riskMoney, setRiskMoney] = useState<string>(saved.riskMoney || '100');
  const [stopPips, setStopPips] = useState<string>(saved.stopPips || '20');
  const [pipValue, setPipValue] = useState<string>(() => {
    if (saved.presetId === presetId && saved.pipValue) return saved.pipValue;
    return String(activePreset.pipValuePerLot);
  });
  const [entryPrice, setEntryPrice] = useState<string>('');
  const [stopPrice, setStopPrice] = useState<string>('');
  const [tpPrice, setTpPrice] = useState<string>('');
  const [copied, setCopied] = useState(false);

  // Sync external pair changes (e.g. when typing a pair inside TradeModal)
  useEffect(() => {
    if (externalPair === undefined) return;
    setPairInput(externalPair);
    const detected = detectPresetIdFromPair(externalPair);
    if (detected && detected !== presetId) {
      const next = SIZER_PRESETS.find((p) => p.id === detected);
      if (next) {
        setPresetId(next.id);
        setPipValue(String(next.pipValuePerLot));
      }
    }
  }, [externalPair]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist user preferences locally
  useEffect(() => {
    saveState({
      balance,
      riskPct,
      stopPips,
      presetId,
      pipValue,
      mode,
      riskInputMode,
      riskMoney,
    });
  }, [balance, riskPct, stopPips, presetId, pipValue, mode, riskInputMode, riskMoney]);

  const handleSelectPreset = (nextId: string) => {
    const next = SIZER_PRESETS.find((p) => p.id === nextId);
    if (!next) return;
    setPresetId(next.id);
    setPipValue(String(next.pipValuePerLot));
  };

  const handlePairChange = (value: string) => {
    setPairInput(value);
    const detected = detectPresetIdFromPair(value);
    if (detected && detected !== presetId) {
      handleSelectPreset(detected);
    }
  };

  const calc = useMemo(() => {
    const bal = Math.max(0, Number(balance) || 0);
    const pv = Math.max(0, Number(pipValue) || 0);

    const moneyRisk =
      riskInputMode === 'percent'
        ? (bal * Math.max(0, Number(riskPct) || 0)) / 100
        : Math.max(0, Number(riskMoney) || 0);
    const effectiveRiskPct = bal > 0 ? (moneyRisk / bal) * 100 : Math.max(0, Number(riskPct) || 0);

    let effectiveStopPips = Math.max(0, Number(stopPips) || 0);
    let direction: 'Long' | 'Short' | null = null;
    let rr: number | null = null;
    let tpReward: number | null = null;
    let tpPips: number | null = null;
    let priceInvalid = false;

    if (mode === 'price') {
      const entry = Number(entryPrice);
      const sl = Number(stopPrice);
      const tp = Number(tpPrice);
      if (
        entryPrice.trim() !== '' &&
        stopPrice.trim() !== '' &&
        Number.isFinite(entry) &&
        Number.isFinite(sl) &&
        entry > 0 &&
        sl > 0 &&
        entry !== sl
      ) {
        direction = entry > sl ? 'Long' : 'Short';
        effectiveStopPips = Math.abs(entry - sl) / activePreset.pipSize;
        if (tpPrice.trim() !== '' && Number.isFinite(tp) && tp > 0) {
          const tpValid = direction === 'Long' ? tp > entry : tp < entry;
          if (tpValid) {
            tpPips = Math.abs(tp - entry) / activePreset.pipSize;
            rr = effectiveStopPips > 0 ? tpPips / effectiveStopPips : null;
            tpReward = rr !== null ? moneyRisk * rr : null;
          } else {
            priceInvalid = true;
          }
        }
      } else {
        effectiveStopPips = 0;
      }
    }

    const size = effectiveStopPips > 0 && pv > 0 ? moneyRisk / (effectiveStopPips * pv) : 0;
    const roundedSize = size > 0 ? (size >= 10 ? Math.round(size * 10) / 10 : Math.round(size * 100) / 100) : 0;

    return {
      bal,
      moneyRisk,
      effectiveRiskPct,
      effectiveStopPips,
      direction,
      rr,
      tpReward,
      tpPips,
      priceInvalid,
      size,
      roundedSize,
      miniLots: size * 10,
      microLots: size * 100,
    };
  }, [
    balance,
    pipValue,
    riskInputMode,
    riskPct,
    riskMoney,
    mode,
    stopPips,
    entryPrice,
    stopPrice,
    tpPrice,
    activePreset.pipSize,
  ]);

  const sizeDisplay =
    calc.size > 0
      ? `${calc.roundedSize.toFixed(calc.roundedSize >= 10 ? 1 : 2)} ${
          activePreset.unitLabel === 'lots' ? (calc.roundedSize === 1 ? 'lot' : 'lots') : 'units'
        }`
      : '—';

  const buildSummaryText = () => {
    const label = pairInput.trim().toUpperCase() || activePreset.shortLabel;
    const parts = [
      `Pair: ${label}${calc.direction ? ` (${calc.direction})` : ''}`,
      `Account balance: ${formatMoney(calc.bal, currencySymbol)}`,
      `Risk: ${formatMoney(calc.moneyRisk, currencySymbol)} (${calc.effectiveRiskPct.toFixed(2)}%)`,
      `Stop distance: ${calc.effectiveStopPips.toFixed(1)} ${activePreset.unitLabel === 'lots' ? 'pips' : 'pts'}`,
      `Position size: ${sizeDisplay}`,
    ];
    if (mode === 'price' && entryPrice && stopPrice) {
      parts.splice(1, 0, `Entry: ${entryPrice} · SL: ${stopPrice}${tpPrice ? ` · TP: ${tpPrice}` : ''}`);
    }
    if (calc.rr !== null && calc.tpReward !== null) {
      parts.push(`Target: ${calc.rr.toFixed(2)}R (${formatMoney(calc.tpReward, currencySymbol)})`);
    } else {
      parts.push(
        `Targets: 2R = +${formatMoney(calc.moneyRisk * 2, currencySymbol)} · 3R = +${formatMoney(
          calc.moneyRisk * 3,
          currencySymbol
        )}`
      );
    }
    if (dailyGuardrail?.hasAnyWarning) {
      parts.push(
        `Daily guardrail alert: today ${dailyGuardrail.todayNetR.toFixed(2)}R across ${dailyGuardrail.todayTradesCount} trades`
      );
    }
    return parts.join('\n');
  };

  const handleCopy = async () => {
    if (calc.size <= 0) return;
    try {
      await navigator.clipboard.writeText(String(calc.roundedSize.toFixed(2)));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // clipboard unavailable
    }
  };

  const handleApply = () => {
    if (!onApplyRisk) return;
    const riskValue =
      riskInputMode === 'percent'
        ? Number(calc.effectiveRiskPct.toFixed(2)).toString()
        : Number(calc.moneyRisk.toFixed(2)).toString();
    onApplyRisk({
      riskValue,
      riskUnit: riskInputMode === 'percent' ? 'percent' : 'money',
      pair: pairInput.trim() || undefined,
      direction: calc.direction || undefined,
      summaryText: buildSummaryText(),
    });
  };

  const handleSend = () => {
    if (!onSendToNox) return;
    const prompt = `Quick pre-trade risk sanity check:\n${buildSummaryText()}\n\nCheck this sizing against my journal stats, daily risk guardrail, and recent discipline. Give a tight verdict and any red flags.`;
    onSendToNox(prompt);
  };

  return (
    <div className="space-y-3">
      {/* Optional header for floating sheet usage */}
      {(title || onClose) && (
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--j-border)]">
          <div className="min-w-0">
            <h3 className="text-xs font-bold tracking-wide uppercase text-[var(--j-text)]">
              {title || 'Risk & lot-size calculator'}
            </h3>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close calculator"
              className="h-7 w-7 rounded-lg flex items-center justify-center text-[var(--j-text-muted)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Mode toggle + Pair preset row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {SIZER_PRESETS.map((p) => {
            const active = p.id === presetId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p.id)}
                title={p.label}
                className={`min-h-[28px] rounded-lg px-2 text-[11px] font-semibold border transition ${
                  active
                    ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
                    : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
                }`}
              >
                {p.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded-lg border border-[var(--j-border)] bg-[var(--j-bg)]/80 p-0.5 shrink-0">
          {(
            [
              { id: 'pips' as const, label: activePreset.unitLabel === 'lots' ? 'Pips' : 'Pts' },
              { id: 'price' as const, label: 'Price' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`min-h-[24px] rounded-md px-2 text-[11px] font-semibold transition ${
                mode === tab.id
                  ? 'bg-[var(--j-accent)] text-[var(--j-accent-fg)]'
                  : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inputs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {externalPair === undefined && (
          <label className="block space-y-1 col-span-2 sm:col-span-1">
            <span className="text-[11px] text-[var(--j-text-muted)]">Pair (optional)</span>
            <input
              type="text"
              value={pairInput}
              onChange={(e) => handlePairChange(e.target.value)}
              placeholder="EURUSD"
              className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono uppercase text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--j-text-muted)]">
            Balance ({currencySymbol})
          </span>
          <input
            type="number"
            min="0"
            step="any"
            value={balance}
            onChange={(e) => setBalance(e.target.value)}
            placeholder="10000"
            className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
          />
        </label>

        <div className="block space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] text-[var(--j-text-muted)]">
              Risk ({riskInputMode === 'percent' ? '%' : currencySymbol})
            </span>
            <button
              type="button"
              onClick={() => {
                if (riskInputMode === 'percent') {
                  setRiskMoney(String(Math.round(calc.moneyRisk * 100) / 100 || 100));
                  setRiskInputMode('money');
                } else {
                  setRiskPct(String(Math.round(calc.effectiveRiskPct * 100) / 100 || 1));
                  setRiskInputMode('percent');
                }
              }}
              className="text-[10px] font-semibold text-[var(--j-accent)] hover:opacity-80 transition"
            >
              Use {riskInputMode === 'percent' ? currencySymbol : '%'}
            </button>
          </div>
          <input
            type="number"
            min="0"
            step="any"
            value={riskInputMode === 'percent' ? riskPct : riskMoney}
            onChange={(e) =>
              riskInputMode === 'percent' ? setRiskPct(e.target.value) : setRiskMoney(e.target.value)
            }
            className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
          />
        </div>

        {mode === 'pips' && (
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--j-text-muted)]">
              Stop ({activePreset.unitLabel === 'lots' ? 'pips' : 'pts'})
            </span>
            <input
              type="number"
              min="0"
              step="any"
              value={stopPips}
              onChange={(e) => setStopPips(e.target.value)}
              placeholder="20"
              className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--j-text-muted)] truncate">
            {currencySymbol}/{activePreset.unitLabel === 'lots' ? 'pip/lot' : 'pt/unit'}
          </span>
          <input
            type="number"
            min="0"
            step="any"
            value={pipValue}
            onChange={(e) => setPipValue(e.target.value)}
            className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
          />
        </label>
      </div>

      {/* Quick risk % chips */}
      {riskInputMode === 'percent' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-[var(--j-text-muted)] uppercase tracking-wider mr-0.5">
            Quick risk
          </span>
          {RISK_PCT_CHIPS.map((pct) => {
            const active = Number(riskPct) === pct;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => setRiskPct(String(pct))}
                className={`min-h-[26px] rounded-md px-2 text-[11px] font-mono font-semibold border transition tabular-nums ${
                  active
                    ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
                    : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                }`}
              >
                {pct}%
              </button>
            );
          })}
        </div>
      )}

      {/* Entry / Stop / Target price inputs when in Price mode */}
      {mode === 'price' && (
        <div className="grid grid-cols-3 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--j-text-muted)]">Entry</span>
            <input
              type="number"
              step="any"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              placeholder={activePreset.pricePlaceholder}
              className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--j-text-muted)]">Stop loss</span>
            <input
              type="number"
              step="any"
              value={stopPrice}
              onChange={(e) => setStopPrice(e.target.value)}
              placeholder={activePreset.slPlaceholder}
              className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--j-text-muted)]">TP (opt)</span>
            <input
              type="number"
              step="any"
              value={tpPrice}
              onChange={(e) => setTpPrice(e.target.value)}
              placeholder="Optional"
              className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
            />
          </label>
        </div>
      )}

      {calc.priceInvalid && (
        <p className="text-[11px] text-[var(--j-warning)]">
          Take profit should be {calc.direction === 'Long' ? 'above' : 'below'} entry for a{' '}
          {calc.direction} trade.
        </p>
      )}

      {/* Daily guardrail alert if active */}
      {dailyGuardrail?.hasAnyWarning && (
        <div
          role="alert"
          className={`rounded-xl border px-3 py-2 flex items-center gap-2 text-[11px] ${
            dailyGuardrail.lossLimitHit || dailyGuardrail.tradeLimitHit
              ? 'border-[var(--j-error)]/35 bg-[var(--j-error-soft)] text-[var(--j-error)]'
              : 'border-[var(--j-warning)]/35 bg-[var(--j-warning-soft)] text-[var(--j-warning)]'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="tabular-nums">
            {dailyGuardrail.lossLimitHit
              ? `Daily loss limit hit (${dailyGuardrail.todayNetR.toFixed(2)}R / -${dailyGuardrail.maxLossR}R).`
              : dailyGuardrail.tradeLimitHit
              ? `Daily trade limit hit (${dailyGuardrail.todayTradesCount}/${dailyGuardrail.maxTrades}).`
              : `Near daily limit · Today ${dailyGuardrail.todayNetR.toFixed(2)}R (${dailyGuardrail.todayTradesCount} trades).`}
          </span>
        </div>
      )}

      {/* Crisp Result Strip */}
      <div className="rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3.5 py-2.5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
              Position size
              {calc.direction ? ` · ${calc.direction}` : ''}
            </p>
            <p className="font-mono text-xl font-bold tabular-nums text-[var(--j-accent)]">
              {sizeDisplay}
            </p>
            {calc.size > 0 && activePreset.unitLabel === 'lots' && (
              <p className="text-[10px] font-mono tabular-nums text-[var(--j-text-muted)]">
                {calc.miniLots.toFixed(1)} mini · {calc.microLots.toFixed(0)} micro
              </p>
            )}
          </div>

          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
              Risk ({calc.effectiveRiskPct.toFixed(2)}%)
            </p>
            <p className="font-mono text-base font-bold tabular-nums text-[var(--j-text)]">
              {formatMoney(calc.moneyRisk, currencySymbol)}
            </p>
            {calc.effectiveStopPips > 0 && (
              <p className="text-[10px] font-mono tabular-nums text-[var(--j-text-muted)]">
                Stop {calc.effectiveStopPips.toFixed(1)}{' '}
                {activePreset.unitLabel === 'lots' ? 'pips' : 'pts'}
              </p>
            )}
          </div>
        </div>

        {/* Reward target strip */}
        {calc.moneyRisk > 0 && (
          <div className="pt-2 border-t border-[var(--j-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[var(--j-text-secondary)]">
            {calc.rr !== null && calc.tpReward !== null ? (
              <>
                <span>
                  TP:{' '}
                  <strong className="text-[var(--j-success)]">
                    +{formatMoney(calc.tpReward, currencySymbol)}
                  </strong>
                </span>
                <span className="text-[var(--j-text)] font-semibold">
                  {calc.rr.toFixed(2)}R
                </span>
              </>
            ) : (
              <>
                <span>
                  2R:{' '}
                  <strong className="text-[var(--j-success)]">
                    +{formatMoney(calc.moneyRisk * 2, currencySymbol)}
                  </strong>
                </span>
                <span>
                  3R:{' '}
                  <strong className="text-[var(--j-success)]">
                    +{formatMoney(calc.moneyRisk * 3, currencySymbol)}
                  </strong>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={calc.size <= 0}
          className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3 text-xs font-medium text-[var(--j-text)] hover:bg-[var(--j-elevated)] disabled:opacity-40 transition"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--j-success)]" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy size</span>
            </>
          )}
        </button>

        {onApplyRisk && (
          <button
            type="button"
            onClick={handleApply}
            disabled={calc.moneyRisk <= 0}
            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-accent)] px-3.5 text-xs font-semibold text-[var(--j-accent-fg)] hover:opacity-90 disabled:opacity-40 transition"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply risk</span>
          </button>
        )}

        {onSendToNox && (
          <button
            type="button"
            onClick={handleSend}
            disabled={calc.size <= 0}
            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-accent)] px-3.5 text-xs font-semibold text-[var(--j-accent-fg)] hover:opacity-90 disabled:opacity-40 transition"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Check with N.O.X</span>
          </button>
        )}
      </div>
    </div>
  );
};
