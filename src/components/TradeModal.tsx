import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calculator, Check, ChevronDown, ImagePlus, Loader2, Mic, Plus, RotateCcw, ScanEye, Square, Tag, Trash2, X } from 'lucide-react';
import { motion } from 'motion/react';
import { DEFAULT_PLAYBOOK } from '../data/quotes';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import { extractTradeFromScreenshot } from '../lib/aiClient';
import { localDateTime, type DailyGuardrailStatus } from '../lib/calculations';
import { compressImageFile } from '../lib/db';
import type {
  CustomField,
  CustomFieldValue,
  Direction,
  JournalSettings,
  MetricUnit,
  Playbook,
  SessionType,
  SetupType,
  Trade,
  TradeOutcome,
  TradeScreenshot,
  TradeScreenshotAudit,
  TradingJournal,
  TradingModel,
} from '../types/journal';

interface TradeModalProps {
  open: boolean;
  trade: Trade | null;
  draftTemplate?: Trade | null;
  initialImages?: TradeScreenshot[];
  initialAudit?: TradeScreenshotAudit | null;
  initialDate?: string;
  defaultMarket?: string;
  activeJournal?: TradingJournal | null;
  settings?: JournalSettings;
  models: TradingModel[];
  fields: CustomField[];
  playbook?: Playbook;
  playbookChecks?: Record<string, boolean>;
  onSavePlaybookChecks?: (checks: Record<string, boolean>) => void;
  existingTags?: string[];
  hasActiveAlarms?: boolean;
  snoozedAlarmName?: string | null;
  dailyGuardrail?: DailyGuardrailStatus;
  onClose: () => void;
  onSave: (trade: Trade) => Promise<void> | void;
  onNotifyError: (msg: string) => void;
}

const PRESET_TAGS = [
  'Patient',
  'High-Conviction',
  'A+ Setup',
  'Clean Execution',
  'FOMO',
  'Early Exit',
  'Revenge',
  'News Volatility',
];

function appendSpokenText(existing: string, spoken: string): string {
  const clean = spoken.trim();
  if (!clean) return existing;
  if (!existing.trim()) return clean;
  const needsSpace = !/\s$/.test(existing);
  return `${existing}${needsSpace ? ' ' : ''}${clean}`;
}

function normalizeTagLabel(raw: string): string {
  return raw.replace(/^#+/, '').trim().replace(/\s+/g, ' ');
}

function parseChecklistLines(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*[-*•]+\s*/, '')
        .replace(/^\s*\[[ xX]?\]\s*/, '')
        .replace(/^\s*\d+[.)]\s+/, '')
        .trim()
    )
    .filter(Boolean);
}

function makeCheckId(scope: string, itemText: string, index: number): string {
  const slug = itemText
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${scope}::${slug || 'item'}::${index}`;
}

export const TradeModal: React.FC<TradeModalProps> = ({
  open,
  trade,
  draftTemplate,
  initialImages,
  initialAudit,
  initialDate,
  defaultMarket,
  activeJournal,
  settings,
  models,
  fields,
  playbook,
  playbookChecks = {},
  onSavePlaybookChecks,
  existingTags = [],
  hasActiveAlarms = false,
  snoozedAlarmName = null,
  dailyGuardrail,
  onClose,
  onSave,
  onNotifyError,
}) => {
  const [date, setDate] = useState('');
  const [pair, setPair] = useState('');
  const [direction, setDirection] = useState<Direction>('Long');
  const [setup, setSetup] = useState<SetupType>('Reversal');
  const [session, setSession] = useState<SessionType>('London');
  const [result, setResult] = useState<TradeOutcome>('BE');
  const [r, setR] = useState('0');
  const [risk, setRisk] = useState('1');
  const [pnlUnit, setPnlUnit] = useState<MetricUnit>('r');
  const [riskUnit, setRiskUnit] = useState<MetricUnit>('r');
  const [currency, setCurrency] = useState('R');
  const [model, setModel] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState('');
  const [custom, setCustom] = useState<Record<string, CustomFieldValue>>({});
  const [images, setImages] = useState<TradeScreenshot[]>([]);
  const [processingImages, setProcessingImages] = useState(false);
  const [analyzingShot, setAnalyzingShot] = useState(false);
  const [shotAudit, setShotAudit] = useState<TradeScreenshotAudit | null>(null);
  const [saving, setSaving] = useState(false);
  const [quickMode, setQuickMode] = useState(false);

  // Collapsible Position Size & Risk Calculator
  const [sizerOpen, setSizerOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [accountBalance, setAccountBalance] = useState('10000');
  const [riskPct, setRiskPct] = useState('1');
  const [stopDistance, setStopDistance] = useState('20');
  const [valuePerUnit, setValuePerUnit] = useState('10');

  const addTagsFromString = useCallback((raw: string) => {
    const parts = raw
      .split(/[,;\n]+/)
      .map(normalizeTagLabel)
      .filter(Boolean);
    if (parts.length === 0) return;

    setTags((prev) => {
      const existingLower = new Set(prev.map((t) => t.toLowerCase()));
      const additions: string[] = [];
      for (const part of parts) {
        if (!existingLower.has(part.toLowerCase())) {
          existingLower.add(part.toLowerCase());
          additions.push(part);
        }
      }
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, []);

  const handleVoiceText = useCallback(
    (fieldKey: string, transcript: string) => {
      if (fieldKey === 'notes') {
        setNotes((prev) => appendSpokenText(prev, transcript));
        return;
      }

      if (fieldKey === 'model') {
        setModel((prev) => appendSpokenText(prev, transcript));
        return;
      }

      if (fieldKey === 'tags') {
        addTagsFromString(transcript);
      }
    },
    [addTagsFromString]
  );

  const audioClipInputRef = useRef<HTMLInputElement | null>(null);

  const {
    activeField,
    interimText,
    isListening,
    isTranscribing,
    elapsedSeconds,
    micBlockedField,
    audioBands,
    toggleField,
    transcribeAudioFile,
    dismissMicFallback,
    stop: stopDictation,
    cancel: cancelDictation,
  } = useVoiceDictation({
    onFinalText: handleVoiceText,
    onError: onNotifyError,
  });

  useEffect(() => {
    if (!open) {
      stopDictation(true);
      dismissMicFallback();
      return;
    }
    const defaultPnlUnit = settings?.defaultPnlUnit || 'r';
    const defaultRiskUnit = settings?.defaultRiskUnit || 'r';
    const defaultCurrency = activeJournal?.currency || settings?.currency || 'R';
    if (activeJournal?.startingBalance && activeJournal.startingBalance > 0) {
      setAccountBalance(String(activeJournal.startingBalance));
    } else {
      setAccountBalance('');
    }
    const source = trade || draftTemplate;
    if (trade) {
      setDate(trade.date.slice(0, 16));
      setPair(trade.pair);
      setDirection(trade.direction);
      setSetup(trade.setup);
      setSession(trade.session);
      setResult(trade.result);
      setR(String(trade.r ?? 0));
      setRisk(String(trade.risk ?? 1));
      setPnlUnit(trade.pnlUnit || defaultPnlUnit);
      setRiskUnit(trade.riskUnit || defaultRiskUnit);
      setCurrency(trade.currency || defaultCurrency);
      setModel(trade.model || '');
      setTags(Array.isArray(trade.tags) ? [...trade.tags] : []);
      setTagInput('');
      setNotes(trade.notes || '');
      setCustom(trade.custom ? { ...trade.custom } : {});
      setImages(trade.images ? [...trade.images] : []);
      setShotAudit(null);
    } else if (source) {
      const now = new Date();
      setDate(source.date ? source.date.slice(0, 16) : localDateTime(now));
      setPair(source.pair);
      setDirection(source.direction);
      setSetup(source.setup);
      setSession(source.session);
      setResult(source.result);
      setR(String(source.r ?? 2));
      setRisk(String(source.risk ?? 1));
      setPnlUnit(source.pnlUnit || defaultPnlUnit);
      setRiskUnit(source.riskUnit || defaultRiskUnit);
      setCurrency(source.currency || defaultCurrency);
      setModel(source.model || '');
      setTags(Array.isArray(source.tags) ? [...source.tags] : []);
      setTagInput('');
      setNotes(source.notes || '');
      setCustom(source.custom ? { ...source.custom } : {});
      setImages(initialImages && initialImages.length > 0 ? [...initialImages] : []);
      setShotAudit(initialAudit || null);
      setQuickMode(false);
    } else {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      setDate(initialDate ? `${initialDate}T${hh}:${mm}` : localDateTime(now));
      setPair('');
      setDirection('Long');
      setSetup('Reversal');
      setSession('London');
      setResult('Win');
      setR('2');
      setRisk('1');
      setPnlUnit(defaultPnlUnit);
      setRiskUnit(defaultRiskUnit);
      setCurrency(defaultCurrency);
      setModel('');
      setTags([]);
      setTagInput('');
      setNotes('');
      setCustom({});
      setImages(initialImages && initialImages.length > 0 ? [...initialImages] : []);
      setShotAudit(initialAudit || null);
      const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;
      const hasPreloadedMedia = Boolean((initialImages && initialImages.length > 0) || initialAudit);
      setQuickMode(isNarrow && !hasPreloadedMedia);
    }
  }, [open, trade, draftTemplate, initialImages, initialAudit, initialDate, settings, activeJournal, stopDictation, dismissMicFallback]);

  const suggestedTags = useMemo(() => {
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const label of [...existingTags, ...PRESET_TAGS]) {
      const clean = normalizeTagLabel(label);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(clean);
      }
    }
    return combined;
  }, [existingTags]);

  const sizerCalculations = useMemo(() => {
    const bal = Math.max(0, Number(accountBalance || 0));
    const pct = Math.max(0, Number(riskPct || 0));
    const stop = Math.max(0, Number(stopDistance || 0));
    const unitVal = Math.max(0, Number(valuePerUnit || 0));
    const dollarRisk = (bal * pct) / 100;
    const positionSize = stop > 0 && unitVal > 0 ? dollarRisk / (stop * unitVal) : 0;
    return {
      dollarRisk,
      positionSize,
    };
  }, [accountBalance, riskPct, stopDistance, valuePerUnit]);

  const checklistData = useMemo(() => {
    const src = playbook || DEFAULT_PLAYBOOK;
    const modelKey: 'rev' | 'cont' | 'core' =
      setup === 'Reversal' ? 'rev' : setup === 'Continuation' ? 'cont' : 'core';
    const modelLabel =
      modelKey === 'rev' ? 'Reversal model' : modelKey === 'cont' ? 'Continuation model' : 'Core narrative';
    const pick = (k: keyof Playbook) => {
      const raw = (src[k] || '').trim();
      return parseChecklistLines(raw || DEFAULT_PLAYBOOK[k]);
    };
    const groups = [
      { key: modelKey, scope: `pb-${modelKey}`, title: modelLabel, items: pick(modelKey) },
      { key: 'entry' as const, scope: 'pb-entry', title: 'Entry criteria', items: pick('entry') },
      { key: 'risk' as const, scope: 'pb-risk', title: 'Risk & invalidation', items: pick('risk') },
    ];
    let total = 0;
    let checked = 0;
    for (const g of groups) {
      g.items.forEach((item, idx) => {
        total += 1;
        if (playbookChecks[makeCheckId(g.scope, item, idx)]) checked += 1;
      });
    }
    return { groups, total, checked };
  }, [playbook, playbookChecks, setup]);

  const handleToggleChecklistItem = useCallback(
    (checkId: string) => {
      if (!onSavePlaybookChecks) return;
      const next = { ...playbookChecks };
      if (next[checkId]) delete next[checkId];
      else next[checkId] = true;
      onSavePlaybookChecks(next);
    },
    [onSavePlaybookChecks, playbookChecks]
  );

  const handleResetActiveChecklist = useCallback(() => {
    if (!onSavePlaybookChecks) return;
    const prefixes = checklistData.groups.map((g) => `${g.scope}::`);
    const next: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(playbookChecks)) {
      if (!prefixes.some((p) => k.startsWith(p))) {
        next[k] = v;
      }
    }
    onSavePlaybookChecks(next);
  }, [checklistData.groups, onSavePlaybookChecks, playbookChecks]);

  if (!open) return null;

  const toggleTag = (label: string) => {
    const clean = normalizeTagLabel(label);
    if (!clean) return;
    setTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === clean.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== clean.toLowerCase());
      }
      return [...prev, clean];
    });
  };

  const handleAddTagInput = () => {
    if (!tagInput.trim()) return;
    addTagsFromString(tagInput);
    setTagInput('');
  };

  const handleGallerySelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setProcessingImages(true);
    try {
      const files = Array.from(fileList);
      const compressed = await Promise.all(files.map((file) => compressImageFile(file)));
      setImages((prev) => [...prev, ...compressed]);
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Failed to attach image.');
    } finally {
      setProcessingImages(false);
      e.target.value = '';
    }
  };

  const handleAnalyzeScreenshot = async (shot?: TradeScreenshot) => {
    const target = shot || images[images.length - 1];
    if (!target || analyzingShot) return;
    setAnalyzingShot(true);
    try {
      const { draft } = await extractTradeFromScreenshot(target.dataUrl, {
        caption: notes.trim() || undefined,
        defaultMarket: defaultMarket || undefined,
      });
      if (draft.pair && !pair.trim()) setPair(draft.pair);
      else if (draft.pair) setPair(draft.pair);
      if (draft.direction) setDirection(draft.direction);
      if (draft.setup) setSetup(draft.setup);
      if (draft.session) setSession(draft.session);
      if (draft.result) setResult(draft.result);
      if (draft.r !== null && Number.isFinite(draft.r)) setR(String(draft.r));
      if (draft.risk !== null && Number.isFinite(draft.risk)) setRisk(String(draft.risk));
      if (draft.model && !model.trim()) setModel(draft.model);
      if (draft.tags.length > 0) addTagsFromString(draft.tags.join(','));
      if (draft.notes) {
        setNotes((prev) => (prev.trim() ? `${prev.trim()}\n\n${draft.notes}` : draft.notes));
      }
      setShotAudit(draft.audit);
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Screenshot analysis failed.');
    } finally {
      setAnalyzingShot(false);
    }
  };

  const handleOutcomeChange = (next: TradeOutcome) => {
    setResult(next);
    const currentR = Number(r);
    if (next === 'BE') {
      setR('0');
    } else if (next === 'Loss' && currentR > 0) {
      setR(String(-Math.abs(currentR)));
    } else if ((next === 'Win' || next === 'Missed') && currentR < 0) {
      setR(String(Math.abs(currentR)));
    }
  };

  const updateCustomText = (fieldId: string, val: string) => {
    setCustom((prev) => ({ ...prev, [fieldId]: val }));
  };

  const updateCustomBoth = (fieldId: string, part: 'text' | 'number', val: string) => {
    setCustom((prev) => {
      const existing = prev[fieldId];
      const obj =
        typeof existing === 'object' && existing !== null
          ? { ...existing }
          : { text: typeof existing === 'string' ? existing : '', number: '' };
      obj[part] = val;
      return { ...prev, [fieldId]: obj };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    stopDictation(false);
    const cleanedPair = pair.trim().toUpperCase();
    if (!cleanedPair) {
      onNotifyError('Please enter a symbol or pair.');
      return;
    }

    const pendingTypedTags = tagInput
      .split(/[,;\n]+/)
      .map(normalizeTagLabel)
      .filter(Boolean);
    const finalTags = Array.from(
      new Set([...tags, ...pendingTypedTags].map(normalizeTagLabel).filter(Boolean))
    );

    setSaving(true);
    try {
      const shouldSnapshotChecklist =
        checklistData.total > 0 &&
        (!trade || checklistOpen || checklistData.checked > 0 || trade.checklistTotal === undefined);
      const savedChecklistScore = shouldSnapshotChecklist
        ? checklistData.checked
        : trade?.checklistScore;
      const savedChecklistTotal = shouldSnapshotChecklist
        ? checklistData.total
        : trade?.checklistTotal;

      const payload: Trade = {
        id: trade?.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
        journalId: trade?.journalId || activeJournal?.id,
        date: date || localDateTime(),
        pair: cleanedPair,
        direction,
        setup,
        session,
        result,
        r: Number(r || 0),
        risk: Math.max(0, Number(risk || 0)),
        pnlUnit,
        riskUnit,
        currency: (currency || 'R').trim().slice(0, 8) || 'R',
        model: model.trim(),
        tags: finalTags,
        notes: notes.trim(),
        ...(savedChecklistTotal !== undefined && savedChecklistTotal > 0
          ? {
              checklistScore: Math.min(
                savedChecklistTotal,
                Math.max(0, savedChecklistScore ?? 0)
              ),
              checklistTotal: savedChecklistTotal,
            }
          : {}),
        custom,
        images,
        createdAt: trade?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await onSave(payload);
    } finally {
      setSaving(false);
    }
  };

  const renderMicButton = (fieldKey: string, label: string, compact = false) => {
    const isThisField = activeField === fieldKey;
    const busyOther = isTranscribing && !isThisField;
    return (
      <button
        type="button"
        onClick={() => void toggleField(fieldKey)}
        disabled={busyOther}
        aria-label={isThisField && isListening ? `Stop voice input for ${label}` : `Speak ${label}`}
        title={isThisField && isListening ? 'Stop dictation' : `Speak ${label}`}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border transition shrink-0 whitespace-nowrap ${
          compact ? 'min-h-[44px] min-w-[44px]' : 'min-h-[36px] px-3 py-1.5 text-xs font-semibold'
        } ${
          isThisField && isTranscribing
            ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
            : isThisField && isListening
            ? 'bg-[var(--j-error-soft)] border-[var(--j-error)]/50 text-[var(--j-error)]'
            : 'glass-subcard text-[var(--j-accent)] hover:border-[var(--j-accent-border)] hover:bg-[var(--j-elevated)]'
        } disabled:opacity-45`}
      >
        {isThisField && isTranscribing ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            {!compact && <span>Transcribing…</span>}
          </>
        ) : isThisField && isListening ? (
          <>
            <Square className="w-3.5 h-3.5 fill-current" />
            {!compact && <span>Stop voice</span>}
          </>
        ) : (
          <>
            <Mic className="w-4 h-4" />
            {!compact && <span>Voice to text</span>}
          </>
        )}
      </button>
    );
  };

  return (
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
        aria-labelledby="trade-modal-heading"
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl glass-modal overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile bottom-sheet handle */}
        <div className="sm:hidden pt-2.5 pb-0.5 flex justify-center shrink-0" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[var(--j-border-strong)]" />
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--j-border)] shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[var(--j-accent)]">
              Execution record
            </p>
            <h2 id="trade-modal-heading" className="text-lg font-bold text-[var(--j-text)] truncate">
              {trade ? 'Edit trade' : 'Log a trade'}
            </h2>
            {(snoozedAlarmName || hasActiveAlarms) && (
              <p className="mt-0.5 text-[11px] text-[var(--j-text-muted)] truncate">
                {snoozedAlarmName
                  ? `${snoozedAlarmName} auto-snoozed (+5m) · focus protected`
                  : 'Session alerts silenced while logging'}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Form detail level"
              className="inline-flex rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setQuickMode(true)}
                className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold transition ${
                  quickMode
                    ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                    : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
                }`}
              >
                Quick
              </button>
              <button
                type="button"
                onClick={() => setQuickMode(false)}
                className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold transition ${
                  !quickMode
                    ? 'bg-[var(--j-elevated)] text-[var(--j-text)] border border-[var(--j-border-strong)]'
                    : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)] border border-transparent'
                }`}
              >
                Full
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trade form"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--j-text-muted)] hover:bg-[var(--j-surface)] hover:text-[var(--j-text)] transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!trade && dailyGuardrail?.hasAnyWarning && (
            <div
              role="alert"
              className={`rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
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
                      ? `Today's net R is ${dailyGuardrail.todayNetR.toFixed(2)}R (limit -${dailyGuardrail.maxLossR}R).`
                      : dailyGuardrail.lossLimitNear
                      ? `Today's net R is ${dailyGuardrail.todayNetR.toFixed(2)}R (near -${dailyGuardrail.maxLossR}R limit).`
                      : null,
                    dailyGuardrail.tradeLimitHit
                      ? `Already logged ${dailyGuardrail.todayTradesCount}/${dailyGuardrail.maxTrades} trades today.`
                      : dailyGuardrail.tradeLimitNear
                      ? `Logged ${dailyGuardrail.todayTradesCount}/${dailyGuardrail.maxTrades} trades today — 1 remaining.`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              </div>
            </div>
          )}

          <input
            ref={audioClipInputRef}
            type="file"
            accept="audio/*"
            capture="user"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                void transcribeAudioFile(micBlockedField || 'notes', file);
              }
            }}
            className="hidden"
          />

          {activeField && (
            <div className="rounded-xl bg-[var(--j-accent-soft)] border border-[var(--j-accent-border)] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div aria-hidden="true" className="flex items-center gap-[2px] h-5 shrink-0">
                  {audioBands.slice(0, 10).map((level, idx) => (
                    <span
                      key={idx}
                      className="w-[2.5px] h-5 rounded-full bg-[var(--j-accent)] origin-center transition-transform duration-75"
                      style={{ transform: `scaleY(${Math.max(0.18, level)})` }}
                    />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--j-accent)] tabular-nums">
                    {isTranscribing
                      ? 'Transcribing speech…'
                      : isListening
                      ? `Recording ${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, '0')}`
                      : 'Preparing microphone…'}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--j-text)] truncate">
                    {interimText || 'Speak clearly into your microphone…'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => cancelDictation()}
                  className="min-h-[36px] rounded-lg px-2.5 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => stopDictation(false)}
                  className="min-h-[36px] rounded-lg bg-[var(--j-accent)] px-3 text-xs font-bold text-[var(--j-accent-fg)] hover:opacity-90 transition"
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {micBlockedField && !activeField && (
            <div className="rounded-xl glass-subcard border border-[var(--j-accent-border)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Mic className="w-4 h-4 text-[var(--j-accent)] shrink-0" />
                <span className="text-xs text-[var(--j-text)]">
                  Live browser mic is unavailable here — record or upload an audio clip for{' '}
                  <strong className="font-semibold text-[var(--j-text)]">{micBlockedField}</strong>.
                </span>
              </div>
              <div className="flex items-center gap-1.5 ml-auto shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleField(micBlockedField)}
                  className="min-h-[34px] rounded-lg glass-subcard px-2.5 py-1 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition"
                >
                  Try live mic
                </button>
                <button
                  type="button"
                  onClick={() => audioClipInputRef.current?.click()}
                  className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-accent)] px-3 py-1 text-xs font-bold text-[var(--j-accent-fg)] hover:opacity-90 transition"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Record / upload clip</span>
                </button>
                <button
                  type="button"
                  onClick={dismissMicFallback}
                  aria-label="Dismiss voice note options"
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-text)] transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--j-text-secondary)]">Date & time</span>
              <input
                type="datetime-local"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] font-mono tabular-nums"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--j-text-secondary)]">Symbol / pair</span>
              <input
                type="text"
                value={pair}
                onChange={(e) => setPair(e.target.value)}
                placeholder={defaultMarket ? `e.g. ${defaultMarket}` : 'EURUSD, XAUUSD, BTCUSDT'}
                required
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] uppercase placeholder:normal-case placeholder:text-[var(--j-text-muted)]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--j-text-secondary)]">Direction</span>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as Direction)}
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)]"
              >
                <option value="Long">Long</option>
                <option value="Short">Short</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--j-text-secondary)]">Setup type</span>
              <select
                value={setup}
                onChange={(e) => setSetup(e.target.value as SetupType)}
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)]"
              >
                <option value="Reversal">Reversal</option>
                <option value="Continuation">Continuation</option>
                <option value="Breakout">Breakout</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--j-text-secondary)]">Session</span>
              <select
                value={session}
                onChange={(e) => setSession(e.target.value as SessionType)}
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)]"
              >
                <option value="London">London</option>
                <option value="New York">New York</option>
                <option value="Asia">Asia</option>
                <option value="Overlap">Overlap</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <div className="sm:col-span-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--j-text-secondary)]">Outcome</span>
                {result === 'Missed' && (
                  <span className="text-[11px] font-medium text-[var(--j-warning)]">
                    Tracked separately — excluded from realized win rate &amp; P&amp;L
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Trade outcome">
                {(
                  [
                    {
                      value: 'Win' as TradeOutcome,
                      label: 'Win',
                      activeClass:
                        'bg-[var(--j-success-soft)] border-[var(--j-success)]/60 text-[var(--j-success)] ',
                    },
                    {
                      value: 'Loss' as TradeOutcome,
                      label: 'Loss',
                      activeClass:
                        'bg-[var(--j-error-soft)] border-[var(--j-error)]/60 text-[var(--j-error)] ',
                    },
                    {
                      value: 'BE' as TradeOutcome,
                      label: 'BE',
                      activeClass:
                        'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)] ',
                    },
                    {
                      value: 'Missed' as TradeOutcome,
                      label: 'Missed',
                      activeClass:
                        'bg-[var(--j-warning-soft)] border-[var(--j-warning)]/60 text-[var(--j-warning)] ',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = result === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleOutcomeChange(opt.value)}
                      className={`min-h-[44px] rounded-xl border text-xs sm:text-sm font-bold transition ${
                        selected
                          ? opt.activeClass
                          : 'glass-subcard text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Flexible Profit/Loss with Unit Toggle */}
            <div className="rounded-xl glass-subcard p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="trade-pnl-input" className="text-xs font-medium text-[var(--j-text-secondary)]">
                  {result === 'Missed' ? 'Missed move' : 'Profit / loss'}{' '}
                  <span className="text-[var(--j-accent)]">
                    (
                    {pnlUnit === 'r'
                      ? 'R-Ratio'
                      : pnlUnit === 'percent'
                      ? '%'
                      : pnlUnit === 'money'
                      ? currency
                      : 'Value'}
                    )
                  </span>
                </label>
                <div className="inline-flex rounded-lg bg-[var(--j-bg)]/90 border border-[var(--j-border)] p-0.5">
                  {(
                    [
                      { id: 'r' as MetricUnit, label: 'R' },
                      { id: 'percent' as MetricUnit, label: '%' },
                      {
                        id: 'money' as MetricUnit,
                        label: currency && currency.toUpperCase() !== 'R' ? currency : '$',
                      },
                      { id: 'value' as MetricUnit, label: 'Val' },
                    ] as const
                  ).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setPnlUnit(u.id)}
                      className={`min-h-[28px] px-2 rounded-md text-[11px] font-bold transition ${
                        pnlUnit === u.id
                          ? 'bg-[var(--j-accent)] text-[var(--j-accent-fg)]'
                          : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
                      }`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="trade-pnl-input"
                type="number"
                step="any"
                value={r}
                onChange={(e) => setR(e.target.value)}
                required
                placeholder={pnlUnit === 'money' ? '250.00' : pnlUnit === 'percent' ? '2.5' : '2.0'}
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] font-mono tabular-nums"
              />
            </div>

            {/* Flexible Risk with Unit Toggle */}
            <div className="rounded-xl glass-subcard p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="trade-risk-input" className="text-xs font-medium text-[var(--j-text-secondary)]">
                  Risk{' '}
                  <span className="text-[var(--j-accent)]">
                    (
                    {riskUnit === 'r'
                      ? 'R-Ratio'
                      : riskUnit === 'percent'
                      ? '%'
                      : riskUnit === 'money'
                      ? currency
                      : 'Value'}
                    )
                  </span>
                </label>
                <div className="inline-flex rounded-lg bg-[var(--j-bg)]/90 border border-[var(--j-border)] p-0.5">
                  {(
                    [
                      { id: 'r' as MetricUnit, label: 'R' },
                      { id: 'percent' as MetricUnit, label: '%' },
                      {
                        id: 'money' as MetricUnit,
                        label: currency && currency.toUpperCase() !== 'R' ? currency : '$',
                      },
                      { id: 'value' as MetricUnit, label: 'Val' },
                    ] as const
                  ).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setRiskUnit(u.id)}
                      className={`min-h-[28px] px-2 rounded-md text-[11px] font-bold transition ${
                        riskUnit === u.id
                          ? 'bg-[var(--j-accent)] text-[var(--j-accent-fg)]'
                          : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
                      }`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="trade-risk-input"
                type="number"
                step="any"
                min="0"
                value={risk}
                onChange={(e) => setRisk(e.target.value)}
                placeholder={riskUnit === 'money' ? '100.00' : '1.0'}
                className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] font-mono tabular-nums"
              />
            </div>

            {(pnlUnit === 'money' || riskUnit === 'money') && (
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl glass-subcard px-3.5 py-2.5">
                <span className="text-xs font-medium text-[var(--j-text-secondary)]">Currency selection</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['R', '$', '€', '£', '¥', '₦'].map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setCurrency(sym)}
                      className={`min-h-[32px] min-w-[34px] rounded-lg border px-2 text-xs font-bold transition ${
                        currency.toUpperCase() === sym.toUpperCase()
                          ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
                          : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
                      }`}
                    >
                      {sym === 'R' ? 'Default (R)' : sym}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={8}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.slice(0, 8))}
                    aria-label="Custom currency symbol"
                    className="w-14 min-h-[32px] rounded-lg glass-input px-2 text-center text-xs font-mono text-[var(--j-text)]"
                  />
                </div>
              </div>
            )}
          </div>

          {quickMode && (
            <button
              type="button"
              onClick={() => setQuickMode(false)}
              className="w-full min-h-[40px] rounded-xl border border-dashed border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3.5 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition"
            >
              Add screenshots, AI audit, labels, or risk calculator
            </button>
          )}

          {!quickMode && (
          <>
          {/* Collapsible Position Size & Risk Calculator */}
          <div className="rounded-xl glass-subcard overflow-hidden">
            <button
              type="button"
              onClick={() => setSizerOpen((v) => !v)}
              aria-expanded={sizerOpen}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--j-surface)] transition"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--j-text-secondary)]">
                <Calculator className="w-4 h-4 text-[var(--j-accent)]" />
                <span>Position size & risk calculator</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--j-text-muted)] transition-transform ${
                  sizerOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {sizerOpen && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--j-border)] space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--j-text-muted)]">
                      Balance ({currency && currency.toUpperCase() !== 'R' ? currency : '$'})
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={accountBalance}
                      placeholder="10000"
                      onChange={(e) => setAccountBalance(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--j-text-muted)]">Risk (%)</span>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={riskPct}
                      onChange={(e) => setRiskPct(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--j-text-muted)]">Stop (pips/pts)</span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={stopDistance}
                      onChange={(e) => setStopDistance(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--j-text-muted)]">
                      {currency && currency.toUpperCase() !== 'R' ? currency : '$'}/unit per pip
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={valuePerUnit}
                      onChange={(e) => setValuePerUnit(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg glass-input px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--j-text)]"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--j-text-secondary)]">
                  <span className="tabular-nums">
                    Money risk:{' '}
                    <strong className="font-mono text-[var(--j-text)]">
                      {currency && currency.toUpperCase() !== 'R' ? currency : '$'}
                      {sizerCalculations.dollarRisk.toFixed(2)}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    Suggested size:{' '}
                    <strong className="font-mono text-[var(--j-accent)]">
                      {sizerCalculations.positionSize.toFixed(2)} lots / units
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Setup / Model Description with Voice-to-Text */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="trade-model-input" className="text-xs font-medium text-[var(--j-text-secondary)]">
                Setup / model description
              </label>
              {renderMicButton('model', 'setup description')}
            </div>
            <input
              id="trade-model-input"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="e.g. London liquidity sweep reversal"
              className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
            />
            {models.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModel(m.name)}
                    className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium border transition ${
                      model === m.name
                        ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
                        : 'glass-subcard text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Execution & Psychology Tags */}
          <div className="pt-2 border-t border-[var(--j-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="trade-tag-input" className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--j-text-secondary)]">
                <Tag className="w-3.5 h-3.5 text-[var(--j-accent)]" />
                <span>Labels & psychology tags</span>
              </label>
              {renderMicButton('tags', 'trade tags')}
            </div>

            <div className="flex items-center gap-2">
              <input
                id="trade-tag-input"
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    handleAddTagInput();
                  }
                }}
                placeholder="Add label (e.g. FOMO, Patient, High-Conviction)…"
                className="flex-1 min-w-0 min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
              />
              <button
                type="button"
                onClick={handleAddTagInput}
                disabled={!tagInput.trim()}
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl glass-subcard px-3.5 py-2 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-accent-border)] disabled:opacity-40 transition shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--j-accent)]" />
                <span>Add</span>
              </button>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tg) => (
                  <button
                    key={tg}
                    type="button"
                    onClick={() => toggleTag(tg)}
                    aria-label={`Remove tag ${tg}`}
                    className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-accent-soft)] border border-[var(--j-accent-border)] px-2.5 py-1 text-xs font-semibold text-[var(--j-accent)] hover:bg-[var(--j-error-soft)] hover:border-[var(--j-error)]/45 hover:text-[var(--j-error)] transition"
                  >
                    <span>#{tg}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {suggestedTags.map((preset) => {
                const selected = tags.some((t) => t.toLowerCase() === preset.toLowerCase());
                if (selected) return null;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => toggleTag(preset)}
                    className="min-h-[30px] rounded-lg glass-subcard px-2.5 py-1 text-[11px] font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:border-[var(--j-border-strong)] transition"
                  >
                    + {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dynamic Custom Properties */}
          {fields.length > 0 && (
            <div className="pt-2 border-t border-[var(--j-border)] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {fields.map((f) => {
                  const val = custom[f.id];
                  const strVal = typeof val === 'string' ? val : '';
                  const objVal =
                    typeof val === 'object' && val !== null
                      ? val
                      : { text: strVal, number: '' };

                  return (
                    <div key={f.id} className={f.type === 'both' ? 'sm:col-span-2' : ''}>
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--j-text-secondary)]">
                          {f.name}
                          {f.required ? ' *' : ''}
                        </span>

                        {f.options.length > 0 ? (
                          <select
                            value={strVal}
                            onChange={(e) => updateCustomText(f.id, e.target.value)}
                            required={f.required}
                            className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)]"
                          >
                            <option value="">Choose…</option>
                            {f.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                            {strVal && !f.options.includes(strVal) && (
                              <option value={strVal}>{strVal}</option>
                            )}
                          </select>
                        ) : f.type === 'both' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              value={objVal.text || ''}
                              onChange={(e) => updateCustomBoth(f.id, 'text', e.target.value)}
                              placeholder={f.hint || 'Text value'}
                              required={f.required}
                              className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
                            />
                            <input
                              type="number"
                              step="any"
                              value={objVal.number || ''}
                              onChange={(e) => updateCustomBoth(f.id, 'number', e.target.value)}
                              placeholder="Numeric value"
                              className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] font-mono tabular-nums placeholder:text-[var(--j-text-muted)]"
                            />
                          </div>
                        ) : (
                          <input
                            type={f.type === 'number' ? 'number' : 'text'}
                            step={f.type === 'number' ? 'any' : undefined}
                            value={strVal}
                            onChange={(e) => updateCustomText(f.id, e.target.value)}
                            placeholder={f.hint || 'Enter value'}
                            required={f.required}
                            className="w-full min-h-[44px] rounded-xl glass-input px-3 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Multiple Gallery Screenshots (no capture attr so camera is not forced open) */}
          <div className="pt-2 border-t border-[var(--j-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-medium text-[var(--j-text-secondary)]">
                  Trade screenshots ({images.length})
                </span>
                <span className="block text-[11px] text-[var(--j-text-muted)]">
                  Select one or multiple chart images from your gallery. Camera is never forced open.
                </span>
              </div>
              <label className="min-h-[40px] inline-flex items-center gap-2 rounded-xl glass-subcard px-3.5 py-2 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-accent-border)] cursor-pointer transition shrink-0">
                <ImagePlus className="w-4 h-4 text-[var(--j-accent)]" />
                <span>{processingImages ? 'Adding…' : 'Add images'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleGallerySelect}
                  className="sr-only"
                />
              </label>
            </div>

            {images.length > 0 && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {images.map((img) => (
                    <div
                      key={img.id}
                      className="relative group rounded-xl overflow-hidden border border-[var(--j-border-strong)] bg-[var(--j-bg)] aspect-video"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name || 'Trade chart screenshot'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAnalyzeScreenshot(img)}
                        disabled={analyzingShot}
                        aria-label={`Analyze ${img.name}`}
                        title="Extract trade draft & audit"
                        className="absolute bottom-1.5 left-1.5 min-h-[28px] inline-flex items-center gap-1 rounded-lg bg-[var(--j-bg-secondary)]/92 border border-[var(--j-accent-border)] px-2 text-[10px] font-semibold text-[var(--j-accent)] hover:bg-[var(--j-surface)] disabled:opacity-50 transition"
                      >
                        <ScanEye className="w-3 h-3" />
                        <span>{analyzingShot ? 'Reading…' : 'Draft'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((x) => x.id !== img.id))}
                        aria-label={`Remove ${img.name}`}
                        className="absolute top-1.5 right-1.5 h-8 w-8 flex items-center justify-center rounded-lg bg-[var(--j-bg)]/85 border border-[var(--j-border-strong)] text-[var(--j-error)] hover:bg-[var(--j-elevated)] transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAnalyzeScreenshot(images[0])}
                    disabled={analyzingShot}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-accent-soft)] border border-[var(--j-accent-border)] px-3.5 text-xs font-semibold text-[var(--j-accent)] hover:brightness-110 disabled:opacity-50 transition"
                  >
                    {analyzingShot ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ScanEye className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {analyzingShot
                        ? 'Analyzing screenshot…'
                        : 'Analyze screenshot & auto-fill trade'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {shotAudit && (
              <div
                className={`rounded-xl border px-3.5 py-3 space-y-2 ${
                  shotAudit.verdict === 'Valid'
                    ? 'border-[var(--j-success)]/35 bg-[var(--j-success-soft)]'
                    : shotAudit.verdict === 'Invalid'
                    ? 'border-[var(--j-error)]/35 bg-[var(--j-error-soft)]'
                    : 'border-[var(--j-warning)]/35 bg-[var(--j-warning-soft)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--j-text)]">
                    J.A.R.V.I.S. MSL Audit
                  </span>
                  <span className="rounded-md bg-[var(--j-bg-secondary)]/80 border border-[var(--j-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--j-text)]">
                    {shotAudit.verdict}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--j-text-secondary)]">
                  {shotAudit.summary}
                </p>
                {shotAudit.strengths.length > 0 && (
                  <p className="text-[11px] text-[var(--j-success)]">
                    Strengths: {shotAudit.strengths.join(' · ')}
                  </p>
                )}
                {shotAudit.issues.length > 0 && (
                  <p className="text-[11px] text-[var(--j-error)]">
                    Issues: {shotAudit.issues.join(' · ')}
                  </p>
                )}
                {shotAudit.missingChecks.length > 0 && (
                  <p className="text-[11px] text-[var(--j-warning)]">
                    Verify: {shotAudit.missingChecks.join(' · ')}
                  </p>
                )}
              </div>
            )}
          </div>

          </>
          )}

          {/* Collapsible Pre-trade MSL Checklist (always accessible in Quick & Full modes) */}
          {onSavePlaybookChecks && checklistData.total > 0 && (
            <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] overflow-hidden">
              <button
                type="button"
                onClick={() => setChecklistOpen((v) => !v)}
                aria-expanded={checklistOpen}
                className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--j-elevated)] transition"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-md border shrink-0 ${
                      checklistData.checked === checklistData.total
                        ? 'bg-[var(--j-success)] border-[var(--j-success)] text-[var(--j-accent-fg)]'
                        : 'border-[var(--j-border-strong)] bg-[var(--j-bg-secondary)] text-[var(--j-text-muted)]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                  <span className="text-xs font-semibold text-[var(--j-text)] truncate">
                    Pre-trade MSL checklist
                  </span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      checklistData.checked === checklistData.total
                        ? 'text-[var(--j-success)]'
                        : 'text-[var(--j-text-muted)]'
                    }`}
                  >
                    {checklistData.checked}/{checklistData.total}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--j-text-muted)] transition-transform ${
                      checklistOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>
              {checklistOpen && (
                <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--j-border)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--j-text-muted)]">
                      Synced with Playbook · {setup} rules
                    </span>
                    {checklistData.checked > 0 && (
                      <button
                        type="button"
                        onClick={handleResetActiveChecklist}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--j-text-muted)] hover:text-[var(--j-text)] transition"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--j-border)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--j-success)] transition-all duration-200"
                      style={{
                        width: `${Math.round((checklistData.checked / checklistData.total) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="space-y-3">
                    {checklistData.groups.map((group) => (
                      <div key={group.scope} className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
                          {group.title}
                        </p>
                        <div className="space-y-1">
                          {group.items.map((item, idx) => {
                            const id = makeCheckId(group.scope, item, idx);
                            const isChecked = Boolean(playbookChecks[id]);
                            return (
                              <button
                                key={id}
                                type="button"
                                role="checkbox"
                                aria-checked={isChecked}
                                onClick={() => handleToggleChecklistItem(id)}
                                className={`w-full min-h-[38px] flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                                  isChecked
                                    ? 'bg-[var(--j-success-soft)]'
                                    : 'hover:bg-[var(--j-elevated)]'
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`mt-0.5 h-4 w-4 shrink-0 rounded border flex items-center justify-center transition ${
                                    isChecked
                                      ? 'bg-[var(--j-success)] border-[var(--j-success)] text-[var(--j-accent-fg)]'
                                      : 'border-[var(--j-border-strong)] bg-[var(--j-bg-secondary)] text-transparent'
                                  }`}
                                >
                                  <Check className="w-3 h-3 stroke-[3]" />
                                </span>
                                <span
                                  className={`text-xs leading-relaxed ${
                                    isChecked
                                      ? 'text-[var(--j-text-muted)] line-through'
                                      : 'text-[var(--j-text-secondary)]'
                                  }`}
                                >
                                  {item}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Execution Notes with Voice-to-Text */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="trade-notes-input" className="text-xs font-medium text-[var(--j-text-secondary)]">
                Execution notes
              </label>
              {renderMicButton('notes', 'execution notes')}
            </div>
            <textarea
              id="trade-notes-input"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Speak or type: Why this setup? What confirmed it? What did you learn?"
              className="w-full rounded-xl glass-input px-3 py-2.5 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] resize-y"
            />
          </div>

          <div className="pt-2 pb-safe flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-5 py-2 text-sm font-semibold text-[var(--j-text)] hover:bg-[var(--j-elevated)] transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || processingImages}
              className="min-h-[44px] rounded-xl bg-[var(--j-accent)] px-6 py-2 text-sm font-bold text-[var(--j-accent-fg)] hover:opacity-90 disabled:opacity-60 transition"
            >
              {saving ? 'Saving…' : 'Save trade'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
};
