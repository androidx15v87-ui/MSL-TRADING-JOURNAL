import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { generateId, localDateTime } from '../lib/calculations';
import type {
  Direction,
  JournalSettings,
  SessionType,
  SetupType,
  Trade,
  TradeOutcome,
} from '../types/journal';

interface CsvImportModalProps {
  open: boolean;
  activeJournalId?: string | null;
  activeJournalName?: string;
  settings?: JournalSettings;
  onClose: () => void;
  onImportTrades: (trades: Trade[]) => void;
}

type FieldKey =
  | 'date'
  | 'pair'
  | 'direction'
  | 'setup'
  | 'session'
  | 'result'
  | 'r'
  | 'risk'
  | 'model'
  | 'tags'
  | 'notes';

const FIELD_META: Array<{ key: FieldKey; label: string; required?: boolean; hints: string[] }> = [
  { key: 'date', label: 'Date / Time', hints: ['date', 'time', 'timestamp', 'opened', 'entry date', 'datetime', 'day'] },
  { key: 'pair', label: 'Pair / Symbol', required: true, hints: ['pair', 'symbol', 'instrument', 'ticker', 'asset', 'market', 'contract'] },
  { key: 'direction', label: 'Direction', hints: ['direction', 'side', 'type', 'bias', 'long/short', 'position', 'action'] },
  { key: 'setup', label: 'Setup', hints: ['setup', 'strategy', 'playbook', 'pattern', 'category'] },
  { key: 'session', label: 'Session', hints: ['session', 'killzone', 'window', 'market session'] },
  { key: 'result', label: 'Outcome', hints: ['result', 'outcome', 'status', 'win/loss', 'wl', 'grade'] },
  { key: 'r', label: 'Net P&L / R', required: true, hints: ['r', 'r-multiple', 'r multiple', 'rmultiple', 'pnl', 'p&l', 'profit', 'net', 'return', 'gain', 'rr'] },
  { key: 'risk', label: 'Risk', hints: ['risk', 'risk %', 'risk r', 'stop', 'risk amount'] },
  { key: 'model', label: 'Model', hints: ['model', 'entry model', 'system'] },
  { key: 'tags', label: 'Tags / Labels', hints: ['tag', 'tags', 'label', 'labels', 'mistake', 'confluence'] },
  { key: 'notes', label: 'Notes', hints: ['note', 'notes', 'comment', 'comments', 'review', 'journal', 'reason', 'description'] },
];

function detectDelimiter(sample: string): ',' | ';' | '\t' {
  const firstLine = sample.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }
  if (tabs > commas && tabs > semis) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function autoMapHeaders(headers: string[]): Record<FieldKey, number> {
  const mapping: Record<FieldKey, number> = {
    date: -1,
    pair: -1,
    direction: -1,
    setup: -1,
    session: -1,
    result: -1,
    r: -1,
    risk: -1,
    model: -1,
    tags: -1,
    notes: -1,
  };
  const used = new Set<number>();
  const normalized = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9&% /_-]/g, '').trim());

  // Pass 1: exact match
  for (const field of FIELD_META) {
    const idx = normalized.findIndex((h, i) => !used.has(i) && field.hints.includes(h));
    if (idx !== -1) {
      mapping[field.key] = idx;
      used.add(idx);
    }
  }

  // Pass 2: substring match
  for (const field of FIELD_META) {
    if (mapping[field.key] !== -1) continue;
    const idx = normalized.findIndex(
      (h, i) => !used.has(i) && h.length > 0 && field.hints.some((hint) => hint.length >= 3 && h.includes(hint))
    );
    if (idx !== -1) {
      mapping[field.key] = idx;
      used.add(idx);
    }
  }

  return mapping;
}

function parseNumber(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[,$€£¥%R\s+]/gi, (m) => (m === '+' ? '' : '')).replace(/,/g, '');
  const parenNeg = /^\((.+)\)$/.exec(raw.trim());
  const normalized = parenNeg ? `-${parenNeg[1].replace(/[^0-9.]/g, '')}` : cleaned;
  const num = Number(normalized);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function normalizeDirection(raw: string): Direction {
  const s = raw.trim().toLowerCase();
  if (s.startsWith('s') || s.includes('sell') || s.includes('bear') || s === 'put') return 'Short';
  return 'Long';
}

function normalizeSetup(raw: string): SetupType {
  const s = raw.trim().toLowerCase();
  if (s.includes('rev')) return 'Reversal';
  if (s.includes('cont')) return 'Continuation';
  if (s.includes('break') || s === 'bo') return 'Breakout';
  return 'Other';
}

function normalizeSession(raw: string): SessionType {
  const s = raw.trim().toLowerCase();
  if (s.includes('over') || s.includes('ldn/ny')) return 'Overlap';
  if (s.includes('lon') || s === 'ldn') return 'London';
  if (s.includes('ny') || s.includes('new york')) return 'New York';
  if (s.includes('asia') || s.includes('tok') || s.includes('syd')) return 'Asia';
  return 'Other';
}

function normalizeOutcome(raw: string, pnlValue: number): TradeOutcome {
  const s = raw.trim().toLowerCase();
  if (s.includes('miss') || s.includes('skip')) return 'Missed';
  if (s === 'be' || s.includes('break') || s.includes('flat') || s.includes('scratch')) return 'BE';
  if (s === 'w' || s.includes('win') || s.includes('profit') || s === 'tp') return 'Win';
  if (s === 'l' || s.includes('loss') || s.includes('lose') || s === 'sl') return 'Loss';
  if (pnlValue > 0) return 'Win';
  if (pnlValue < 0) return 'Loss';
  return 'BE';
}

function normalizeDateTime(raw: string, fallback: string): string {
  const s = raw.trim();
  if (!s) return fallback;
  const isoMatch = /^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}))?/.exec(s);
  if (isoMatch) {
    return `${isoMatch[1]}T${isoMatch[2] || '09:00'}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    const hh = String(parsed.getHours()).padStart(2, '0');
    const mi = String(parsed.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
  }
  return fallback;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  activeJournalId,
  activeJournalName,
  settings,
  onClose,
  onImportTrades,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [manualMap, setManualMap] = useState<Partial<Record<FieldKey, number>>>({});

  const parsed = useMemo(() => {
    if (!rawText.trim()) return { headers: [] as string[], rows: [] as string[][] };
    const allRows = parseCsvRows(rawText);
    if (allRows.length < 2) return { headers: allRows[0] || [], rows: [] as string[][] };
    return {
      headers: allRows[0],
      rows: allRows.slice(1),
    };
  }, [rawText]);

  const effectiveMap = useMemo(() => {
    const auto = autoMapHeaders(parsed.headers);
    return { ...auto, ...manualMap } as Record<FieldKey, number>;
  }, [parsed.headers, manualMap]);

  const mappedTrades = useMemo(() => {
    if (parsed.headers.length === 0 || parsed.rows.length === 0) return [];
    const fallbackDate = localDateTime();
    const nowIso = new Date().toISOString();
    const defaultPnlUnit = settings?.defaultPnlUnit || 'r';
    const defaultRiskUnit = settings?.defaultRiskUnit || 'r';
    const defaultCurrency = settings?.currency || 'R';

    const list: Trade[] = [];
    for (const row of parsed.rows) {
      const getVal = (key: FieldKey) => {
        const idx = effectiveMap[key];
        return idx >= 0 && idx < row.length ? row[idx].trim() : '';
      };

      const pair = getVal('pair').toUpperCase().slice(0, 40);
      const rawR = getVal('r');
      const rawResult = getVal('result');
      if (!pair && !rawR && !rawResult) continue;

      const rVal = parseNumber(rawR);
      const riskVal = Math.abs(parseNumber(getVal('risk')));
      const result = normalizeOutcome(rawResult, rVal);
      const signedR =
        result === 'Loss' && rVal > 0 ? -rVal : result === 'Win' && rVal < 0 ? Math.abs(rVal) : rVal;

      const tagsRaw = getVal('tags');
      const tags = tagsRaw
        ? tagsRaw
            .split(/[,|;]/)
            .map((t) => t.trim().replace(/^#/, '').slice(0, 32))
            .filter(Boolean)
            .slice(0, 12)
        : [];

      list.push({
        id: generateId(),
        journalId: activeJournalId || undefined,
        date: normalizeDateTime(getVal('date'), fallbackDate),
        pair: pair || 'UNKNOWN',
        direction: normalizeDirection(getVal('direction')),
        setup: normalizeSetup(getVal('setup')),
        session: normalizeSession(getVal('session')),
        result,
        r: signedR,
        risk: riskVal,
        pnlUnit: defaultPnlUnit,
        riskUnit: defaultRiskUnit,
        currency: defaultCurrency,
        model: getVal('model').slice(0, 80),
        tags,
        notes: getVal('notes').slice(0, 2000),
        custom: {},
        images: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    return list;
  }, [parsed, effectiveMap, activeJournalId, settings?.defaultPnlUnit, settings?.defaultRiskUnit, settings?.currency]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (file.size > 5 * 1024 * 1024) {
      setError('CSV file is too large (max 5 MB).');
      return;
    }
    setFileName(file.name);
    setManualMap({});
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      setError('Could not read the selected file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImport = () => {
    if (mappedTrades.length === 0) {
      setError('No valid rows found to import. Check your column mapping.');
      return;
    }
    onImportTrades(mappedTrades);
    setRawText('');
    setFileName('');
    setManualMap({});
    setError(null);
    onClose();
  };

  const previewRows = mappedTrades.slice(0, 5);
  const hasParsedHeaders = parsed.headers.length > 0 && parsed.rows.length > 0;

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
        aria-labelledby="csv-import-title"
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl glass-modal overflow-hidden"
      >
        <div className="sm:hidden pt-2.5 pb-0.5 flex justify-center shrink-0" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[var(--j-border-strong)]" />
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--j-border)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl border border-[var(--j-accent-border)] bg-[var(--j-accent-soft)] flex items-center justify-center text-[var(--j-accent)] shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="csv-import-title"
                className="font-display text-lg font-bold text-[var(--j-text)] truncate"
              >
                Import trades from CSV
              </h2>
              <p className="text-xs text-[var(--j-text-muted)] truncate">
                {activeJournalName
                  ? `Adding rows into ${activeJournalName}`
                  : 'Upload a CSV file or paste rows below'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close CSV import"
            className="h-9 w-9 rounded-xl flex items-center justify-center text-[var(--j-text-muted)] hover:bg-[var(--j-surface)] hover:text-[var(--j-text)] transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Upload / Paste */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-4 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition"
              >
                <Upload className="w-4 h-4 text-[var(--j-accent)]" />
                <span>{fileName ? `Replace file (${fileName})` : 'Choose CSV file'}</span>
              </button>

              {rawText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    setFileName('');
                    setManualMap({});
                    setError(null);
                  }}
                  className="text-xs font-semibold text-[var(--j-text-muted)] hover:text-[var(--j-text)] transition"
                >
                  Clear input
                </button>
              )}
            </div>

            <textarea
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setManualMap({});
                setError(null);
              }}
              rows={4}
              placeholder={
                'date,pair,direction,setup,session,result,r,notes\n2026-12-28 09:30,EURUSD,Long,Reversal,London,Win,2.5,Clean MSL sweep'
              }
              aria-label="Paste CSV content"
              className="w-full rounded-xl glass-input px-3.5 py-2.5 font-mono text-xs text-[var(--j-text)] placeholder:text-[var(--j-text-muted)]"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-[var(--j-error)]/35 bg-[var(--j-error-soft)] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[var(--j-error)]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Column Mapping */}
          {hasParsedHeaders && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
                  Column mapping
                </h3>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--j-success)]/30 bg-[var(--j-success-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--j-success)] tabular-nums">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {mappedTrades.length} valid {mappedTrades.length === 1 ? 'row' : 'rows'} detected
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {FIELD_META.map((field) => (
                  <label key={field.key} className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--j-text-secondary)]">
                      {field.label}
                      {field.required && <span className="text-[var(--j-accent)]"> *</span>}
                    </span>
                    <select
                      value={effectiveMap[field.key]}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setManualMap((prev) => ({ ...prev, [field.key]: val }));
                      }}
                      className="w-full min-h-[38px] rounded-xl glass-input px-2.5 text-xs text-[var(--j-text)]"
                    >
                      <option value={-1}>Skip</option>
                      {parsed.headers.map((header, idx) => (
                        <option key={`${header}-${idx}`} value={idx}>
                          {header || `Column ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Preview */}
          {previewRows.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
                Preview (first {previewRows.length} of {mappedTrades.length})
              </h3>
              <div className="rounded-xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--j-border)] bg-[var(--j-surface)] text-[11px] font-semibold text-[var(--j-text-muted)]">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Pair</th>
                      <th className="py-2.5 px-3">Dir</th>
                      <th className="py-2.5 px-3">Setup</th>
                      <th className="py-2.5 px-3">Session</th>
                      <th className="py-2.5 px-3">Outcome</th>
                      <th className="py-2.5 px-3 text-right">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--j-border)]">
                    {previewRows.map((t) => (
                      <tr key={t.id} className="text-[var(--j-text-secondary)]">
                        <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                          {t.date.replace('T', ' ')}
                        </td>
                        <td className="py-2 px-3 font-semibold text-[var(--j-text)] whitespace-nowrap">
                          {t.pair}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">{t.direction}</td>
                        <td className="py-2 px-3 whitespace-nowrap">{t.setup}</td>
                        <td className="py-2 px-3 whitespace-nowrap">{t.session}</td>
                        <td className="py-2 px-3 whitespace-nowrap">{t.result}</td>
                        <td
                          className={`py-2 px-3 font-mono font-bold text-right tabular-nums whitespace-nowrap ${
                            t.r < 0
                              ? 'text-[var(--j-error)]'
                              : t.r > 0
                              ? 'text-[var(--j-success)]'
                              : 'text-[var(--j-text-secondary)]'
                          }`}
                        >
                          {t.r > 0 ? `+${t.r}` : t.r}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--j-border)] pb-safe flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-4 text-sm font-semibold text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={mappedTrades.length === 0}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[var(--j-accent)] px-5 text-sm font-semibold text-[var(--j-accent-fg)] hover:opacity-90 disabled:opacity-40 transition"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>
              Import {mappedTrades.length} {mappedTrades.length === 1 ? 'trade' : 'trades'}
            </span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
