import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { DEFAULT_ALARMS, DEFAULT_FIELDS, DEFAULT_PLAYBOOK } from '../data/quotes';
import type {
  AIChatMessage,
  AIConversation,
  AIMemoryItem,
  AIModeId,
  AIProject,
  AISettings,
  CustomField,
  CustomFieldValue,
  JournalSettings,
  JournalState,
  Playbook,
  SessionAlarm,
  Trade,
  TradeScreenshot,
  TradingJournal,
  TradingModel,
  UserProfile,
} from '../types/journal';
import { generateId } from './calculations';
import { applyLegacyJournalMigration } from './db';
import { db, handleFirestoreError, OperationType } from './firebase';
import { VALIDATION_LIMITS, VALIDATION_PATTERNS } from './validationConstants';

type SyncActivityListener = (syncing: boolean) => void;
let activeCloudSyncOps = 0;
let idleSyncTimer: ReturnType<typeof setTimeout> | null = null;
const syncActivityListeners = new Set<SyncActivityListener>();

export function subscribeCloudSyncActivity(listener: SyncActivityListener): () => void {
  syncActivityListeners.add(listener);
  listener(activeCloudSyncOps > 0);
  return () => {
    syncActivityListeners.delete(listener);
  };
}

function emitCloudSyncActivity(syncing: boolean): void {
  syncActivityListeners.forEach((listener) => listener(syncing));
}

async function withCloudSyncTracking<T>(fn: () => Promise<T>): Promise<T> {
  if (idleSyncTimer !== null) {
    clearTimeout(idleSyncTimer);
    idleSyncTimer = null;
  }
  const wasIdle = activeCloudSyncOps === 0;
  activeCloudSyncOps += 1;
  if (wasIdle) {
    emitCloudSyncActivity(true);
  }
  const startedAt = Date.now();
  try {
    return await fn();
  } finally {
    activeCloudSyncOps = Math.max(0, activeCloudSyncOps - 1);
    if (activeCloudSyncOps === 0) {
      const holdMs = Math.max(0, 600 - (Date.now() - startedAt));
      if (holdMs === 0) {
        emitCloudSyncActivity(false);
      } else {
        idleSyncTimer = setTimeout(() => {
          idleSyncTimer = null;
          if (activeCloudSyncOps === 0) {
            emitCloudSyncActivity(false);
          }
        }, holdMs);
      }
    }
  }
}

function sanitizeId(raw: string | undefined): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, VALIDATION_LIMITS.idMaxLength);
  if (cleaned.length > 0 && VALIDATION_PATTERNS.id.test(cleaned)) {
    return cleaned;
  }
  return generateId();
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function normalizeTradeDate(raw: string | undefined): string {
  const s = String(raw || '').trim();
  if (VALIDATION_PATTERNS.tradeDate.test(s)) {
    return s.slice(0, VALIDATION_LIMITS.tradePairMaxLength);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return `${s}T12:00`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function sanitizeCustomMap(
  custom: Record<string, CustomFieldValue> | undefined
): Record<string, CustomFieldValue> {
  if (!custom || typeof custom !== 'object') return {};
  const result: Record<string, CustomFieldValue> = {};
  const entries = Object.entries(custom).slice(0, VALIDATION_LIMITS.tradeMaxCustomKeys);
  for (const [rawKey, rawVal] of entries) {
    const key = String(rawKey || '').trim().slice(0, 64);
    if (!key) continue;
    if (typeof rawVal === 'string') {
      result[key] = rawVal.slice(0, VALIDATION_LIMITS.customValueMaxLength);
    } else if (rawVal && typeof rawVal === 'object') {
      const cleaned: { text?: string; number?: string } = {};
      if (typeof rawVal.text === 'string' && rawVal.text.trim()) {
        cleaned.text = rawVal.text.slice(0, VALIDATION_LIMITS.customValueMaxLength);
      }
      if (typeof rawVal.number === 'string' && rawVal.number.trim()) {
        cleaned.number = rawVal.number.slice(0, 64);
      }
      if (cleaned.text !== undefined || cleaned.number !== undefined) {
        result[key] = cleaned;
      }
    }
  }
  return result;
}

function sanitizeTags(tags: string[] | undefined): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = String(raw || '').trim().slice(0, VALIDATION_LIMITS.tradeTagMaxLength);
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= VALIDATION_LIMITS.tradeMaxTags) break;
  }
  return out;
}

function sanitizeTradePayload(uid: string, trade: Trade) {
  const id = sanitizeId(trade.id);
  const rawJournalId = typeof trade.journalId === 'string' ? trade.journalId.trim() : '';
  const journalId = rawJournalId ? sanitizeId(rawJournalId) : undefined;
  const direction = trade.direction === 'Short' ? 'Short' : 'Long';
  const setup = (['Reversal', 'Continuation', 'Breakout', 'Other'].includes(trade.setup)
    ? trade.setup
    : 'Other') as Trade['setup'];
  const session = (['London', 'New York', 'Asia', 'Overlap', 'Other'].includes(trade.session)
    ? trade.session
    : 'Other') as Trade['session'];
  const result = (['Win', 'Loss', 'BE', 'Missed'].includes(trade.result)
    ? trade.result
    : 'BE') as Trade['result'];
  const pnlUnit = (['r', 'percent', 'money', 'value'].includes(String(trade.pnlUnit))
    ? trade.pnlUnit
    : 'r') as NonNullable<Trade['pnlUnit']>;
  const riskUnit = (['r', 'percent', 'money', 'value'].includes(String(trade.riskUnit))
    ? trade.riskUnit
    : 'r') as NonNullable<Trade['riskUnit']>;
  const currency =
    (String(trade.currency || 'R').trim() || 'R').slice(0, VALIDATION_LIMITS.currencyMaxLength);
  const pair = (String(trade.pair || 'UNKNOWN').trim().toUpperCase() || 'UNKNOWN').slice(
    0,
    VALIDATION_LIMITS.tradePairMaxLength
  );

  const hasChecklist =
    typeof trade.checklistTotal === 'number' &&
    Number.isFinite(trade.checklistTotal) &&
    trade.checklistTotal > 0;
  const checklistTotal = hasChecklist
    ? Math.round(
        clampNumber(
          trade.checklistTotal,
          VALIDATION_LIMITS.checklistScoreMin,
          VALIDATION_LIMITS.checklistScoreMax,
          0
        )
      )
    : undefined;
  const checklistScore =
    hasChecklist && checklistTotal !== undefined
      ? Math.round(
          clampNumber(
            trade.checklistScore ?? 0,
            VALIDATION_LIMITS.checklistScoreMin,
            checklistTotal,
            0
          )
        )
      : undefined;

  return {
    id,
    userId: uid,
    ...(journalId ? { journalId } : {}),
    date: normalizeTradeDate(trade.date),
    pair,
    direction,
    setup,
    session,
    result,
    r: clampNumber(trade.r, VALIDATION_LIMITS.rMin, VALIDATION_LIMITS.rMax, 0),
    risk: clampNumber(trade.risk, VALIDATION_LIMITS.riskMin, VALIDATION_LIMITS.riskMax, 1),
    pnlUnit,
    riskUnit,
    currency,
    model: String(trade.model || '').slice(0, VALIDATION_LIMITS.tradeModelMaxLength),
    tags: sanitizeTags(trade.tags),
    notes: String(trade.notes || '').slice(0, VALIDATION_LIMITS.tradeNotesMaxLength),
    ...(checklistScore !== undefined && checklistTotal !== undefined
      ? { checklistScore, checklistTotal }
      : {}),
    custom: sanitizeCustomMap(trade.custom),
  };
}

function sanitizeTradingJournalPayload(uid: string, journal: TradingJournal) {
  const id = sanitizeId(journal.id);
  const name =
    String(journal.name || 'Trading Journal')
      .trim()
      .slice(0, VALIDATION_LIMITS.journalNameMaxLength) || 'Trading Journal';
  const currency =
    (String(journal.currency || 'R').trim() || 'R').slice(0, VALIDATION_LIMITS.currencyMaxLength);
  const isR = currency.toUpperCase() === 'R';
  const startingBalance = isR
    ? 0
    : clampNumber(
        journal.startingBalance,
        VALIDATION_LIMITS.journalMonetaryBalanceMin,
        VALIDATION_LIMITS.journalBalanceMax,
        10000
      );
  const target = clampNumber(
    journal.target ?? 0,
    VALIDATION_LIMITS.journalTargetMin,
    VALIDATION_LIMITS.journalTargetMax,
    0
  );
  const propFirm = String(journal.propFirm || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.journalPropFirmMaxLength);
  const description = String(journal.description || '')
    .trim()
    .slice(0, VALIDATION_LIMITS.journalDescriptionMaxLength);
  const isDeleted = Boolean(journal.isDeleted);
  const deletedAt =
    isDeleted && typeof journal.deletedAt === 'string' && journal.deletedAt.trim()
      ? journal.deletedAt.trim().slice(0, VALIDATION_LIMITS.journalDeletedAtMaxLength)
      : undefined;

  return {
    id,
    userId: uid,
    name,
    startingBalance: Math.round(startingBalance * 100) / 100,
    target: Math.round(target * 100) / 100,
    currency,
    propFirm,
    description,
    isDeleted,
    ...(deletedAt ? { deletedAt } : {}),
  };
}

function sanitizeImagePayload(uid: string, tradeId: string, img: TradeScreenshot) {
  const dataUrl = String(img.dataUrl || '');
  if (
    !VALIDATION_PATTERNS.imageDataUrl.test(dataUrl) ||
    dataUrl.length < 10 ||
    dataUrl.length > VALIDATION_LIMITS.imageDataUrlMaxLength
  ) {
    return null;
  }
  return {
    id: sanitizeId(img.id),
    userId: uid,
    tradeId: sanitizeId(tradeId),
    name: (String(img.name || 'chart.jpg').trim() || 'chart.jpg').slice(
      0,
      VALIDATION_LIMITS.imageNameMaxLength
    ),
    dataUrl,
  };
}

function sanitizeModelPayload(uid: string, model: TradingModel) {
  const id = sanitizeId(model.id);
  const type = (['Reversal', 'Continuation', 'Both'].includes(model.type)
    ? model.type
    : 'Both') as TradingModel['type'];
  return {
    id,
    userId: uid,
    name: (String(model.name || 'Model').trim() || 'Model').slice(
      0,
      VALIDATION_LIMITS.modelNameMaxLength
    ),
    type,
    entry: String(model.entry || '').slice(0, VALIDATION_LIMITS.modelBodyMaxLength),
    risk: String(model.risk || '').slice(0, VALIDATION_LIMITS.modelBodyMaxLength),
  };
}

function sanitizeFieldPayload(uid: string, field: CustomField) {
  const id = sanitizeId(field.id);
  const type = (['text', 'number', 'both'].includes(field.type)
    ? field.type
    : 'text') as CustomField['type'];
  const options = Array.isArray(field.options)
    ? field.options
        .map((o) => String(o || '').trim().slice(0, VALIDATION_LIMITS.fieldOptionMaxLength))
        .filter(Boolean)
        .slice(0, VALIDATION_LIMITS.fieldMaxOptions)
    : [];

  return {
    id,
    userId: uid,
    name: (String(field.name || 'Property').trim() || 'Property').slice(
      0,
      VALIDATION_LIMITS.fieldNameMaxLength
    ),
    type,
    required: Boolean(field.required),
    hint: String(field.hint || '').slice(0, VALIDATION_LIMITS.fieldHintMaxLength),
    options,
  };
}

function sanitizeAlarmPayload(uid: string, alarm: SessionAlarm, index: number) {
  const id = sanitizeId(alarm.id);
  const time = VALIDATION_PATTERNS.alarmTime.test(String(alarm.time || ''))
    ? String(alarm.time)
    : '08:00';
  return {
    id,
    userId: uid,
    name: (String(alarm.name || `Session ${index + 1}`).trim() || `Session ${index + 1}`).slice(
      0,
      VALIDATION_LIMITS.alarmNameMaxLength
    ),
    time,
    enabled: Boolean(alarm.enabled),
    sortOrder: clampNumber(index, 0, 20, index),
  };
}

function sanitizeAIMemoryPayload(uid: string, memory: AIMemoryItem) {
  const id = sanitizeId(memory.id);
  const category = (['preference', 'rule', 'goal', 'context'].includes(memory.category)
    ? memory.category
    : 'context') as AIMemoryItem['category'];
  const content = (String(memory.content || '').trim() || 'Preference').slice(
    0,
    VALIDATION_LIMITS.memoryContentMaxLength
  );
  return {
    id,
    userId: uid,
    content,
    category,
  };
}

function sanitizeWorkspaceFields(
  uid: string,
  state: Pick<JournalState, 'profile' | 'playbook' | 'settings'>
) {
  const freq = VALIDATION_LIMITS.quoteFrequencies.includes(state.settings.quoteFrequency)
    ? state.settings.quoteFrequency
    : 60;
  const defaultPnlUnit = (['r', 'percent', 'money', 'value'].includes(
    String(state.settings.defaultPnlUnit)
  )
    ? state.settings.defaultPnlUnit
    : 'r') as NonNullable<JournalSettings['defaultPnlUnit']>;
  const defaultRiskUnit = (['r', 'percent', 'money', 'value'].includes(
    String(state.settings.defaultRiskUnit)
  )
    ? state.settings.defaultRiskUnit
    : 'r') as NonNullable<JournalSettings['defaultRiskUnit']>;
  const currency =
    (String(state.settings.currency || 'R').trim() || 'R').slice(
      0,
      VALIDATION_LIMITS.currencyMaxLength
    );
  const glassTheme = (VALIDATION_LIMITS.glassThemes.includes(
    String(state.settings.glassTheme)
  )
    ? state.settings.glassTheme
    : 'midnight-glass') as NonNullable<JournalSettings['glassTheme']>;
  return {
    uid,
    displayName: String(state.profile.name || '').slice(0, VALIDATION_LIMITS.displayNameMaxLength),
    defaultMarket: String(state.profile.market || '').slice(
      0,
      VALIDATION_LIMITS.defaultMarketMaxLength
    ),
    playbookCore: String(state.playbook.core || '').slice(
      0,
      VALIDATION_LIMITS.playbookSectionMaxLength
    ),
    playbookRev: String(state.playbook.rev || '').slice(
      0,
      VALIDATION_LIMITS.playbookSectionMaxLength
    ),
    playbookCont: String(state.playbook.cont || '').slice(
      0,
      VALIDATION_LIMITS.playbookSectionMaxLength
    ),
    playbookEntry: String(state.playbook.entry || '').slice(
      0,
      VALIDATION_LIMITS.playbookSectionMaxLength
    ),
    playbookRisk: String(state.playbook.risk || '').slice(
      0,
      VALIDATION_LIMITS.playbookSectionMaxLength
    ),
    quoteFrequency: freq,
    quoteNotifications: Boolean(state.settings.quoteNotifications),
    defaultPnlUnit,
    defaultRiskUnit,
    currency,
    glassTheme,
    dailyMaxLossR: Math.round(
      clampNumber(
        state.settings.dailyMaxLossR ?? 0,
        VALIDATION_LIMITS.dailyMaxLossRMin,
        VALIDATION_LIMITS.dailyMaxLossRMax,
        0
      ) * 100
    ) / 100,
    dailyMaxTrades: Math.round(
      clampNumber(
        state.settings.dailyMaxTrades ?? 0,
        VALIDATION_LIMITS.dailyMaxTradesMin,
        VALIDATION_LIMITS.dailyMaxTradesMax,
        0
      )
    ),
  };
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

export function ensureCloudWorkspace(
  uid: string,
  localState: JournalState,
  googleDisplayName?: string | null
): Promise<{ isNewWorkspace: boolean }> {
  return withCloudSyncTracking(async () => {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (snap.exists()) {
    return { isNewWorkspace: false };
  }

  const seedState: JournalState = {
    ...localState,
    profile: {
      name: localState.profile.name || googleDisplayName || '',
      market: localState.profile.market || '',
    },
  };

  try {
    await setDoc(userRef, {
      ...sanitizeWorkspaceFields(uid, seedState),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  // Push local models, custom fields, alarms, trades & images into subcollections
  await writeSubcollectionsInBatches(uid, seedState);
  return { isNewWorkspace: true };
  });
}

async function writeSubcollectionsInBatches(uid: string, state: JournalState): Promise<void> {
  type PendingWrite = { ref: ReturnType<typeof doc>; data: Record<string, unknown>; path: string };
  const writes: PendingWrite[] = [];

  for (const journal of state.journals || []) {
    const payload = sanitizeTradingJournalPayload(uid, journal);
    writes.push({
      ref: doc(db, 'users', uid, 'journals', payload.id),
      data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      path: `users/${uid}/journals/${payload.id}`,
    });
  }

  for (const model of state.models) {
    const payload = sanitizeModelPayload(uid, model);
    writes.push({
      ref: doc(db, 'users', uid, 'models', payload.id),
      data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      path: `users/${uid}/models/${payload.id}`,
    });
  }

  for (const field of state.fields) {
    const payload = sanitizeFieldPayload(uid, field);
    writes.push({
      ref: doc(db, 'users', uid, 'customFields', payload.id),
      data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      path: `users/${uid}/customFields/${payload.id}`,
    });
  }

  state.alarms.forEach((alarm, index) => {
    const payload = sanitizeAlarmPayload(uid, alarm, index);
    writes.push({
      ref: doc(db, 'users', uid, 'alarms', payload.id),
      data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      path: `users/${uid}/alarms/${payload.id}`,
    });
  });

  // Ensure trades are queued before their images so existsAfter succeeds even if chunked
  for (const trade of state.trades) {
    const payload = sanitizeTradePayload(uid, trade);
    writes.push({
      ref: doc(db, 'users', uid, 'trades', payload.id),
      data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      path: `users/${uid}/trades/${payload.id}`,
    });
  }

  for (const trade of state.trades) {
    const tradeId = sanitizeId(trade.id);
    for (const img of trade.images || []) {
      const imgPayload = sanitizeImagePayload(uid, tradeId, img);
      if (!imgPayload) continue;
      writes.push({
        ref: doc(db, 'users', uid, 'tradeImages', imgPayload.id),
        data: { ...imgPayload, createdAt: serverTimestamp() },
        path: `users/${uid}/tradeImages/${imgPayload.id}`,
      });
    }
  }

  const CHUNK = 350;
  for (let i = 0; i < writes.length; i += CHUNK) {
    const slice = writes.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.set(item.ref, item.data);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, slice[0]?.path || `users/${uid}`);
    }
  }
}

export function cloudSaveJournal(uid: string, journal: TradingJournal): Promise<void> {
  return withCloudSyncTracking(async () => {
  const payload = sanitizeTradingJournalPayload(uid, journal);
  const path = `users/${uid}/journals/${payload.id}`;
  const ref = doc(db, 'users', uid, 'journals', payload.id);

  let exists = false;
  try {
    exists = (await getDoc(ref)).exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        name: payload.name,
        startingBalance: payload.startingBalance,
        target: payload.target,
        currency: payload.currency,
        propFirm: payload.propFirm,
        description: payload.description,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
  });
}

export function cloudSoftDeleteJournal(uid: string, journal: TradingJournal): Promise<void> {
  return withCloudSyncTracking(async () => {
  const cleanId = sanitizeId(journal.id);
  const path = `users/${uid}/journals/${cleanId}`;
  const ref = doc(db, 'users', uid, 'journals', cleanId);
  const deletedAt = (journal.deletedAt || new Date().toISOString()).slice(
    0,
    VALIDATION_LIMITS.journalDeletedAtMaxLength
  );

  let exists = false;
  try {
    exists = (await getDoc(ref)).exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        isDeleted: true,
        deletedAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      const payload = sanitizeTradingJournalPayload(uid, {
        ...journal,
        isDeleted: true,
        deletedAt,
      });
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
  });
}

export function mergeMissingLocalTradesToCloud(
  uid: string,
  localState: JournalState,
  cloudTrades: Trade[],
  cloudJournals: TradingJournal[] = []
): Promise<number> {
  return withCloudSyncTracking(async () => {
  const existingJournalIds = new Set(cloudJournals.map((j) => j.id));
  const missingJournals = (localState.journals || []).filter((j) => !existingJournalIds.has(j.id));
  for (const journal of missingJournals) {
    await cloudSaveJournal(uid, journal);
  }

  const existingIds = new Set(cloudTrades.map((t) => t.id));
  const missing = localState.trades.filter((t) => !existingIds.has(t.id));
  if (missing.length === 0) return 0;

  for (const trade of missing) {
    await cloudSaveTrade(uid, trade);
  }
  return missing.length;
  });
}

export function cloudSaveTrade(uid: string, trade: Trade): Promise<void> {
  return withCloudSyncTracking(async () => {
  const payload = sanitizeTradePayload(uid, trade);
  const tradePath = `users/${uid}/trades/${payload.id}`;
  const tradeRef = doc(db, 'users', uid, 'trades', payload.id);

  let existsInCloud = false;
  try {
    const existingSnap = await getDoc(tradeRef);
    existsInCloud = existingSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, tradePath);
  }

  // Fetch existing user tradeImages and filter for this tradeId without composite index
  const imagesPath = `users/${uid}/tradeImages`;
  const existingTradeImages = new Map<string, ReturnType<typeof doc>>();
  try {
    const imgSnap = await getDocs(
      query(collection(db, 'users', uid, 'tradeImages'), where('userId', '==', uid))
    );
    for (const d of imgSnap.docs) {
      const data = d.data();
      if (data.tradeId === payload.id) {
        existingTradeImages.set(d.id, d.ref);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, imagesPath);
  }

  const nextImages = (trade.images || [])
    .map((img) => sanitizeImagePayload(uid, payload.id, img))
    .filter((x): x is NonNullable<ReturnType<typeof sanitizeImagePayload>> => x !== null);
  const nextImageIds = new Set(nextImages.map((img) => img.id));

  const batch = writeBatch(db);
  if (existsInCloud) {
    batch.update(tradeRef, {
      ...(payload.journalId ? { journalId: payload.journalId } : {}),
      date: payload.date,
      pair: payload.pair,
      direction: payload.direction,
      setup: payload.setup,
      session: payload.session,
      result: payload.result,
      r: payload.r,
      risk: payload.risk,
      pnlUnit: payload.pnlUnit,
      riskUnit: payload.riskUnit,
      currency: payload.currency,
      model: payload.model,
      tags: payload.tags,
      notes: payload.notes,
      ...(payload.checklistScore !== undefined && payload.checklistTotal !== undefined
        ? { checklistScore: payload.checklistScore, checklistTotal: payload.checklistTotal }
        : {}),
      custom: payload.custom,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(tradeRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const [existingImgId, ref] of existingTradeImages.entries()) {
    if (!nextImageIds.has(existingImgId)) {
      batch.delete(ref);
    }
  }

  for (const img of nextImages) {
    if (!existingTradeImages.has(img.id)) {
      batch.set(doc(db, 'users', uid, 'tradeImages', img.id), {
        ...img,
        createdAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      existsInCloud ? OperationType.UPDATE : OperationType.CREATE,
      tradePath
    );
  }
  });
}

export function cloudDeleteTrade(uid: string, tradeId: string): Promise<void> {
  return withCloudSyncTracking(async () => {
  const cleanId = sanitizeId(tradeId);
  const tradePath = `users/${uid}/trades/${cleanId}`;
  const tradeRef = doc(db, 'users', uid, 'trades', cleanId);

  const imageRefsToDelete: ReturnType<typeof doc>[] = [];
  try {
    const imgSnap = await getDocs(
      query(collection(db, 'users', uid, 'tradeImages'), where('userId', '==', uid))
    );
    for (const d of imgSnap.docs) {
      if (d.data().tradeId === cleanId) {
        imageRefsToDelete.push(d.ref);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/tradeImages`);
  }

  const batch = writeBatch(db);
  batch.delete(tradeRef);
  for (const ref of imageRefsToDelete) {
    batch.delete(ref);
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, tradePath);
  }
  });
}

export function cloudSaveModel(uid: string, model: TradingModel): Promise<void> {
  return withCloudSyncTracking(async () => {
  const payload = sanitizeModelPayload(uid, model);
  const path = `users/${uid}/models/${payload.id}`;
  const ref = doc(db, 'users', uid, 'models', payload.id);

  let exists = false;
  try {
    exists = (await getDoc(ref)).exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        name: payload.name,
        type: payload.type,
        entry: payload.entry,
        risk: payload.risk,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
  });
}

export function cloudDeleteModel(uid: string, modelId: string): Promise<void> {
  return withCloudSyncTracking(async () => {
  const cleanId = sanitizeId(modelId);
  const path = `users/${uid}/models/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'models', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  });
}

export function cloudSaveField(uid: string, field: CustomField): Promise<void> {
  return withCloudSyncTracking(async () => {
  const payload = sanitizeFieldPayload(uid, field);
  const path = `users/${uid}/customFields/${payload.id}`;
  const ref = doc(db, 'users', uid, 'customFields', payload.id);

  let exists = false;
  try {
    exists = (await getDoc(ref)).exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        name: payload.name,
        type: payload.type,
        required: payload.required,
        hint: payload.hint,
        options: payload.options,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
  });
}

export function cloudDeleteField(uid: string, fieldId: string): Promise<void> {
  return withCloudSyncTracking(async () => {
  const cleanId = sanitizeId(fieldId);
  const path = `users/${uid}/customFields/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customFields', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  });
}

export function cloudSavePlaybook(uid: string, playbook: Playbook): Promise<void> {
  return withCloudSyncTracking(async () => {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      playbookCore: String(playbook.core || '').slice(0, VALIDATION_LIMITS.playbookSectionMaxLength),
      playbookRev: String(playbook.rev || '').slice(0, VALIDATION_LIMITS.playbookSectionMaxLength),
      playbookCont: String(playbook.cont || '').slice(0, VALIDATION_LIMITS.playbookSectionMaxLength),
      playbookEntry: String(playbook.entry || '').slice(
        0,
        VALIDATION_LIMITS.playbookSectionMaxLength
      ),
      playbookRisk: String(playbook.risk || '').slice(0, VALIDATION_LIMITS.playbookSectionMaxLength),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  });
}

export function cloudSaveProfile(uid: string, profile: UserProfile): Promise<void> {
  return withCloudSyncTracking(async () => {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: String(profile.name || '').slice(0, VALIDATION_LIMITS.displayNameMaxLength),
      defaultMarket: String(profile.market || '').slice(
        0,
        VALIDATION_LIMITS.defaultMarketMaxLength
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  });
}

export function cloudSaveAlarmsAndSettings(
  uid: string,
  alarms: SessionAlarm[],
  settings: JournalSettings
): Promise<void> {
  return withCloudSyncTracking(async () => {
  const userPath = `users/${uid}`;
  const freq = VALIDATION_LIMITS.quoteFrequencies.includes(settings.quoteFrequency)
    ? settings.quoteFrequency
    : 60;

  const defaultPnlUnit = (['r', 'percent', 'money', 'value'].includes(
    String(settings.defaultPnlUnit)
  )
    ? settings.defaultPnlUnit
    : 'r') as NonNullable<JournalSettings['defaultPnlUnit']>;
  const defaultRiskUnit = (['r', 'percent', 'money', 'value'].includes(
    String(settings.defaultRiskUnit)
  )
    ? settings.defaultRiskUnit
    : 'r') as NonNullable<JournalSettings['defaultRiskUnit']>;
  const currency =
    (String(settings.currency || 'R').trim() || 'R').slice(0, VALIDATION_LIMITS.currencyMaxLength);
  const glassTheme = (VALIDATION_LIMITS.glassThemes.includes(
    String(settings.glassTheme)
  )
    ? settings.glassTheme
    : 'midnight-glass') as NonNullable<JournalSettings['glassTheme']>;

  const dailyMaxLossR = Math.round(
    clampNumber(
      settings.dailyMaxLossR ?? 0,
      VALIDATION_LIMITS.dailyMaxLossRMin,
      VALIDATION_LIMITS.dailyMaxLossRMax,
      0
    ) * 100
  ) / 100;
  const dailyMaxTrades = Math.round(
    clampNumber(
      settings.dailyMaxTrades ?? 0,
      VALIDATION_LIMITS.dailyMaxTradesMin,
      VALIDATION_LIMITS.dailyMaxTradesMax,
      0
    )
  );

  try {
    await updateDoc(doc(db, 'users', uid), {
      quoteFrequency: freq,
      quoteNotifications: Boolean(settings.quoteNotifications),
      defaultPnlUnit,
      defaultRiskUnit,
      currency,
      glassTheme,
      dailyMaxLossR,
      dailyMaxTrades,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  let existingAlarmIds = new Set<string>();
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'alarms'), where('userId', '==', uid))
    );
    existingAlarmIds = new Set(snap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/alarms`);
  }

  const batch = writeBatch(db);
  const nextIds = new Set<string>();
  alarms.forEach((alarm, idx) => {
    const payload = sanitizeAlarmPayload(uid, alarm, idx);
    nextIds.add(payload.id);
    const ref = doc(db, 'users', uid, 'alarms', payload.id);
    if (existingAlarmIds.has(payload.id)) {
      batch.update(ref, {
        name: payload.name,
        time: payload.time,
        enabled: payload.enabled,
        sortOrder: payload.sortOrder,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  });

  for (const oldId of existingAlarmIds) {
    if (!nextIds.has(oldId)) {
      batch.delete(doc(db, 'users', uid, 'alarms', oldId));
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/alarms`);
  }
  });
}

export function cloudReplaceFullJournal(uid: string, nextState: JournalState): Promise<void> {
  return withCloudSyncTracking(async () => {
  const subcollections = [
    'tradeImages',
    'trades',
    'journals',
    'models',
    'customFields',
    'alarms',
  ] as const;
  const refsToDelete: ReturnType<typeof doc>[] = [];

  for (const sub of subcollections) {
    const path = `users/${uid}/${sub}`;
    try {
      const snap = await getDocs(query(collection(db, 'users', uid, sub), where('userId', '==', uid)));
      for (const d of snap.docs) {
        refsToDelete.push(d.ref);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  const CHUNK = 350;
  for (let i = 0; i < refsToDelete.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const ref of refsToDelete.slice(i, i + CHUNK)) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
    }
  }

  const wsFields = sanitizeWorkspaceFields(uid, nextState);
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      await updateDoc(userRef, {
        displayName: wsFields.displayName,
        defaultMarket: wsFields.defaultMarket,
        playbookCore: wsFields.playbookCore,
        playbookRev: wsFields.playbookRev,
        playbookCont: wsFields.playbookCont,
        playbookEntry: wsFields.playbookEntry,
        playbookRisk: wsFields.playbookRisk,
        quoteFrequency: wsFields.quoteFrequency,
        quoteNotifications: wsFields.quoteNotifications,
        defaultPnlUnit: wsFields.defaultPnlUnit,
        defaultRiskUnit: wsFields.defaultRiskUnit,
        currency: wsFields.currency,
        glassTheme: wsFields.glassTheme,
        dailyMaxLossR: wsFields.dailyMaxLossR,
        dailyMaxTrades: wsFields.dailyMaxTrades,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        ...wsFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  await writeSubcollectionsInBatches(uid, nextState);
  });
}

export function subscribeToCloudJournal(
  uid: string,
  onState: (state: JournalState) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  let workspaceData: {
    profile: UserProfile;
    playbook: Playbook;
    settings: JournalSettings;
  } | null = null;
  let journals: TradingJournal[] = [];
  let rawTrades: Omit<Trade, 'images'>[] = [];
  let rawImages: Array<TradeScreenshot & { tradeId: string }> = [];
  let models: TradingModel[] = [];
  let fields: CustomField[] = DEFAULT_FIELDS.map((f) => ({ ...f, options: [...f.options] }));
  let alarms: SessionAlarm[] = DEFAULT_ALARMS.map((a) => ({ ...a }));

  const ready = {
    workspace: false,
    journals: false,
    trades: false,
    images: false,
    models: false,
    fields: false,
    alarms: false,
  };

  const emitIfReady = () => {
    if (
      !ready.workspace ||
      !ready.journals ||
      !ready.trades ||
      !ready.images ||
      !ready.models ||
      !ready.fields ||
      !ready.alarms ||
      !workspaceData
    ) {
      return;
    }

    const imagesByTrade = new Map<string, TradeScreenshot[]>();
    for (const img of rawImages) {
      const list = imagesByTrade.get(img.tradeId) || [];
      list.push({
        id: img.id,
        name: img.name,
        dataUrl: img.dataUrl,
        createdAt: img.createdAt,
      });
      imagesByTrade.set(img.tradeId, list);
    }

    const trades: Trade[] = rawTrades.map((t) => ({
      ...t,
      images: imagesByTrade.get(t.id) || [],
    }));

    const baseState: JournalState = {
      journals,
      trades,
      models,
      fields,
      playbook: workspaceData.playbook,
      alarms: alarms.length > 0 ? alarms : DEFAULT_ALARMS.map((a) => ({ ...a })),
      profile: workspaceData.profile,
      settings: workspaceData.settings,
    };

    onState(applyLegacyJournalMigration(baseState).state);
  };

  const handleSnapErr = (path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, OperationType.GET, path);
    } catch (wrapped) {
      onError(wrapped);
    }
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        workspaceData = {
          profile: {
            name: typeof d.displayName === 'string' ? d.displayName : '',
            market: typeof d.defaultMarket === 'string' ? d.defaultMarket : '',
          },
          playbook: {
            core: typeof d.playbookCore === 'string' ? d.playbookCore : DEFAULT_PLAYBOOK.core,
            rev: typeof d.playbookRev === 'string' ? d.playbookRev : DEFAULT_PLAYBOOK.rev,
            cont: typeof d.playbookCont === 'string' ? d.playbookCont : DEFAULT_PLAYBOOK.cont,
            entry: typeof d.playbookEntry === 'string' ? d.playbookEntry : DEFAULT_PLAYBOOK.entry,
            risk: typeof d.playbookRisk === 'string' ? d.playbookRisk : DEFAULT_PLAYBOOK.risk,
          },
          settings: {
            quoteFrequency: typeof d.quoteFrequency === 'number' ? d.quoteFrequency : 60,
            quoteNotifications: Boolean(d.quoteNotifications),
            defaultPnlUnit: (['r', 'percent', 'money', 'value'].includes(String(d.defaultPnlUnit))
              ? d.defaultPnlUnit
              : 'r') as JournalSettings['defaultPnlUnit'],
            defaultRiskUnit: (['r', 'percent', 'money', 'value'].includes(
              String(d.defaultRiskUnit)
            )
              ? d.defaultRiskUnit
              : 'r') as JournalSettings['defaultRiskUnit'],
            currency:
              typeof d.currency === 'string' && d.currency.trim()
                ? d.currency.trim().slice(0, VALIDATION_LIMITS.currencyMaxLength)
                : 'R',
            glassTheme: (VALIDATION_LIMITS.glassThemes.includes(String(d.glassTheme))
              ? d.glassTheme
              : 'midnight-glass') as JournalSettings['glassTheme'],
            dailyMaxLossR: typeof d.dailyMaxLossR === 'number' ? d.dailyMaxLossR : 0,
            dailyMaxTrades: typeof d.dailyMaxTrades === 'number' ? d.dailyMaxTrades : 0,
          },
        };
        ready.workspace = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'journals'), where('userId', '==', uid)),
      (snap) => {
        journals = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: String(d.id || docSnap.id),
              name: String(d.name || 'Trading Journal'),
              startingBalance: Number(d.startingBalance ?? 0),
              target: Number(d.target ?? 0),
              currency:
                typeof d.currency === 'string' && d.currency.trim()
                  ? d.currency.trim().slice(0, VALIDATION_LIMITS.currencyMaxLength)
                  : 'R',
              propFirm: typeof d.propFirm === 'string' ? d.propFirm : '',
              description: typeof d.description === 'string' ? d.description : '',
              isDeleted: Boolean(d.isDeleted),
              deletedAt: typeof d.deletedAt === 'string' ? d.deletedAt : undefined,
              createdAt: timestampToIso(d.createdAt),
              updatedAt: timestampToIso(d.updatedAt),
            };
          })
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        ready.journals = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}/journals`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'trades'), where('userId', '==', uid)),
      (snap) => {
        rawTrades = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            journalId:
              typeof d.journalId === 'string' && d.journalId.trim()
                ? d.journalId.trim()
                : undefined,
            date: String(d.date || ''),
            pair: String(d.pair || ''),
            direction: d.direction === 'Short' ? 'Short' : 'Long',
            setup: d.setup || 'Other',
            session: d.session || 'Other',
            result: ['Win', 'Loss', 'BE', 'Missed'].includes(String(d.result)) ? d.result : 'BE',
            r: Number(d.r || 0),
            risk: Number(d.risk ?? 1),
            pnlUnit: ['r', 'percent', 'money', 'value'].includes(String(d.pnlUnit))
              ? d.pnlUnit
              : 'r',
            riskUnit: ['r', 'percent', 'money', 'value'].includes(String(d.riskUnit))
              ? d.riskUnit
              : 'r',
            currency:
              typeof d.currency === 'string' && d.currency.trim()
                ? d.currency.trim().slice(0, VALIDATION_LIMITS.currencyMaxLength)
                : 'R',
            model: String(d.model || ''),
            tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
            notes: String(d.notes || ''),
            checklistScore:
              typeof d.checklistScore === 'number' && Number.isFinite(d.checklistScore)
                ? d.checklistScore
                : undefined,
            checklistTotal:
              typeof d.checklistTotal === 'number' && Number.isFinite(d.checklistTotal)
                ? d.checklistTotal
                : undefined,
            custom: d.custom && typeof d.custom === 'object' ? d.custom : {},
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        ready.trades = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}/trades`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'tradeImages'), where('userId', '==', uid)),
      (snap) => {
        rawImages = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            tradeId: String(d.tradeId || ''),
            name: String(d.name || 'chart.jpg'),
            dataUrl: String(d.dataUrl || ''),
            createdAt: timestampToIso(d.createdAt),
          };
        });
        ready.images = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}/tradeImages`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'models'), where('userId', '==', uid)),
      (snap) => {
        models = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            name: String(d.name || ''),
            type: d.type || 'Both',
            entry: String(d.entry || ''),
            risk: String(d.risk || ''),
          };
        });
        ready.models = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}/models`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'customFields'), where('userId', '==', uid)),
      (snap) => {
        fields = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            name: String(d.name || ''),
            type: d.type || 'text',
            required: Boolean(d.required),
            hint: String(d.hint || ''),
            options: Array.isArray(d.options) ? d.options.map(String) : [],
          };
        });
        ready.fields = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}/customFields`)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'alarms'), where('userId', '==', uid)),
      (snap) => {
        alarms = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: String(d.id || docSnap.id),
              name: String(d.name || ''),
              time: String(d.time || '08:00'),
              enabled: Boolean(d.enabled),
              sortOrder: Number(d.sortOrder ?? 99),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map(({ sortOrder: _order, ...alarm }) => alarm);
        ready.alarms = true;
        emitIfReady();
      },
      handleSnapErr(`users/${uid}/alarms`)
    )
  );

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export function cloudSaveAIMemory(uid: string, memory: AIMemoryItem): Promise<void> {
  return withCloudSyncTracking(async () => {
  const payload = sanitizeAIMemoryPayload(uid, memory);
  const path = `users/${uid}/aiMemories/${payload.id}`;
  const ref = doc(db, 'users', uid, 'aiMemories', payload.id);

  let exists = false;
  try {
    exists = (await getDoc(ref)).exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        content: payload.content,
        category: payload.category,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
  });
}

export function cloudDeleteAIMemory(uid: string, memoryId: string): Promise<void> {
  return withCloudSyncTracking(async () => {
  const cleanId = sanitizeId(memoryId);
  const path = `users/${uid}/aiMemories/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiMemories', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  });
}

export function subscribeToCloudMemories(
  uid: string,
  onMemories: (memories: AIMemoryItem[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'users', uid, 'aiMemories'), where('userId', '==', uid)),
    (snap) => {
      const items: AIMemoryItem[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const cat = (['preference', 'rule', 'goal', 'context'].includes(String(d.category))
            ? String(d.category)
            : 'context') as AIMemoryItem['category'];
          return {
            id: String(d.id || docSnap.id),
            content: String(d.content || '').trim(),
            category: cat,
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        })
        .filter((m) => m.content.length > 0)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onMemories(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users/${uid}/aiMemories`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

// --- J.A.R.V.I.S. Projects, Conversations & Settings Cloud Sync ---

function sanitizeAIProjectPayload(uid: string, project: AIProject) {
  const id = sanitizeId(project.id);
  const name = (String(project.name || 'Project').trim() || 'Project').slice(
    0,
    VALIDATION_LIMITS.aiProjectNameMaxLength
  );
  const description = String(project.description || '').trim().slice(
    0,
    VALIDATION_LIMITS.aiProjectDescMaxLength
  );
  const context = String(project.context || '').trim().slice(
    0,
    VALIDATION_LIMITS.aiProjectContextMaxLength
  );
  const status = (VALIDATION_LIMITS.aiProjectStatuses.includes(String(project.status))
    ? project.status
    : 'active') as AIProject['status'];
  return { id, userId: uid, name, description, context, status };
}

function sanitizeAIConversationMessages(messages: AIChatMessage[] | undefined) {
  if (!Array.isArray(messages)) return [];
  const compact: Array<Record<string, unknown>> = [];
  const slice = messages.slice(-VALIDATION_LIMITS.aiConvMaxMessages);
  for (const m of slice) {
    if (!m || typeof m !== 'object') continue;
    const role = m.role === 'model' ? 'model' : 'user';
    const text = String(m.text || '').slice(0, 12000);
    if (!text.trim() && role === 'user') continue;
    const entry: Record<string, unknown> = {
      id: sanitizeId(m.id),
      role,
      text,
      createdAt: String(m.createdAt || new Date().toISOString()).slice(0, 40),
    };
    if (m.mode && VALIDATION_LIMITS.aiModes.includes(String(m.mode))) entry.mode = m.mode;
    if (m.modelTier && VALIDATION_LIMITS.aiModelTiers.includes(String(m.modelTier))) {
      entry.modelTier = m.modelTier;
    }
    if (m.feedback === 'up' || m.feedback === 'down') entry.feedback = m.feedback;
    if (m.viaVoice) entry.viaVoice = true;
    if (m.error) entry.error = true;
    if (m.interrupted) entry.interrupted = true;
    if (Array.isArray(m.actions) && m.actions.length > 0) {
      entry.actions = m.actions.slice(0, 12).map((a) => ({
        name: String(a.name || '').slice(0, 60),
        label: String(a.label || '').slice(0, 200),
        ok: Boolean(a.ok),
      }));
    }
    if (Array.isArray(m.sources) && m.sources.length > 0) {
      entry.sources = m.sources.slice(0, 10).map((s) => ({
        title: String(s.title || 'Source').slice(0, 120),
        uri: String(s.uri || '').slice(0, 500),
      }));
    }
    // Strip base64 image dataUrls so Firestore docs stay compact and fast
    compact.push(entry);
  }
  return compact;
}

function sanitizeAIConversationPayload(uid: string, conv: AIConversation) {
  const id = sanitizeId(conv.id);
  const title = (String(conv.title || 'New conversation').trim() || 'New conversation').slice(
    0,
    VALIDATION_LIMITS.aiConvTitleMaxLength
  );
  const mode = (VALIDATION_LIMITS.aiModes.includes(String(conv.mode))
    ? conv.mode
    : 'general') as AIModeId;
  const projectId =
    typeof conv.projectId === 'string' && conv.projectId.trim()
      ? sanitizeId(conv.projectId)
      : undefined;
  const messages = sanitizeAIConversationMessages(conv.messages);
  return {
    id,
    userId: uid,
    title,
    ...(projectId ? { projectId } : {}),
    mode,
    messages,
  };
}

function sanitizeAISettingsPayload(uid: string, settings: AISettings) {
  const theme = (VALIDATION_LIMITS.aiThemes.includes(String(settings.theme))
    ? settings.theme
    : 'dark') as AISettings['theme'];
  const modelTier = (VALIDATION_LIMITS.aiModelTiers.includes(String(settings.modelTier))
    ? settings.modelTier
    : 'balanced') as AISettings['modelTier'];
  const defaultMode = (VALIDATION_LIMITS.aiModes.includes(String(settings.defaultMode))
    ? settings.defaultMode
    : 'general') as AISettings['defaultMode'];
  const responseStyle = (VALIDATION_LIMITS.aiResponseStyles.includes(String(settings.responseStyle))
    ? settings.responseStyle
    : 'balanced') as AISettings['responseStyle'];
  return {
    id: 'preferences',
    userId: uid,
    theme,
    modelTier,
    defaultMode,
    responseStyle,
    memoryEnabled: Boolean(settings.memoryEnabled),
    showTimestamps: Boolean(settings.showTimestamps),
  };
}

export function cloudSaveAIProject(uid: string, project: AIProject): Promise<void> {
  return withCloudSyncTracking(async () => {
    const payload = sanitizeAIProjectPayload(uid, project);
    const path = `users/${uid}/aiProjects/${payload.id}`;
    const ref = doc(db, 'users', uid, 'aiProjects', payload.id);

    let exists = false;
    try {
      exists = (await getDoc(ref)).exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    try {
      if (exists) {
        await updateDoc(ref, {
          name: payload.name,
          description: payload.description,
          context: payload.context,
          status: payload.status,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  });
}

export function cloudDeleteAIProject(uid: string, projectId: string): Promise<void> {
  return withCloudSyncTracking(async () => {
    const cleanId = sanitizeId(projectId);
    const path = `users/${uid}/aiProjects/${cleanId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'aiProjects', cleanId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

export function subscribeToCloudAIProjects(
  uid: string,
  onProjects: (projects: AIProject[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'users', uid, 'aiProjects'), where('userId', '==', uid)),
    (snap) => {
      const items: AIProject[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const status = (VALIDATION_LIMITS.aiProjectStatuses.includes(String(d.status))
            ? String(d.status)
            : 'active') as AIProject['status'];
          return {
            id: String(d.id || docSnap.id),
            name: String(d.name || 'Project').trim(),
            description: String(d.description || '').trim(),
            context: String(d.context || '').trim(),
            status,
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onProjects(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users/${uid}/aiProjects`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

export function cloudSaveAIConversation(uid: string, conv: AIConversation): Promise<void> {
  return withCloudSyncTracking(async () => {
    const payload = sanitizeAIConversationPayload(uid, conv);
    const path = `users/${uid}/aiConversations/${payload.id}`;
    const ref = doc(db, 'users', uid, 'aiConversations', payload.id);

    let exists = false;
    try {
      exists = (await getDoc(ref)).exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    try {
      if (exists) {
        await updateDoc(ref, {
          title: payload.title,
          projectId: payload.projectId ? payload.projectId : deleteField(),
          mode: payload.mode,
          messages: payload.messages,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  });
}

export function cloudDeleteAIConversation(uid: string, conversationId: string): Promise<void> {
  return withCloudSyncTracking(async () => {
    const cleanId = sanitizeId(conversationId);
    const path = `users/${uid}/aiConversations/${cleanId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'aiConversations', cleanId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

export function subscribeToCloudAIConversations(
  uid: string,
  onConversations: (conversations: AIConversation[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'users', uid, 'aiConversations'), where('userId', '==', uid)),
    (snap) => {
      const items: AIConversation[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const mode = (VALIDATION_LIMITS.aiModes.includes(String(d.mode))
            ? String(d.mode)
            : 'general') as AIModeId;
          const rawMsgs = Array.isArray(d.messages) ? d.messages : [];
          const messages: AIChatMessage[] = rawMsgs
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .map((m) => ({
              id: String(m.id || generateId()),
              role: m.role === 'model' ? 'model' : 'user',
              text: String(m.text || ''),
              createdAt: String(m.createdAt || timestampToIso(d.updatedAt)),
              mode:
                typeof m.mode === 'string' && VALIDATION_LIMITS.aiModes.includes(m.mode)
                  ? (m.mode as AIModeId)
                  : undefined,
              modelTier:
                typeof m.modelTier === 'string' &&
                VALIDATION_LIMITS.aiModelTiers.includes(m.modelTier)
                  ? (m.modelTier as AISettings['modelTier'])
                  : undefined,
              feedback: m.feedback === 'up' || m.feedback === 'down' ? m.feedback : undefined,
              viaVoice: m.viaVoice ? true : undefined,
              error: m.error ? true : undefined,
              interrupted: m.interrupted ? true : undefined,
              actions: Array.isArray(m.actions) ? (m.actions as AIChatMessage['actions']) : undefined,
              sources: Array.isArray(m.sources) ? (m.sources as AIChatMessage['sources']) : undefined,
            }));
          return {
            id: String(d.id || docSnap.id),
            title: String(d.title || 'New conversation'),
            projectId:
              typeof d.projectId === 'string' && d.projectId.trim() ? d.projectId.trim() : undefined,
            mode,
            messages,
            updatedAt: timestampToIso(d.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onConversations(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users/${uid}/aiConversations`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

export function cloudSaveAISettings(uid: string, settings: AISettings): Promise<void> {
  return withCloudSyncTracking(async () => {
    const payload = sanitizeAISettingsPayload(uid, settings);
    const path = `users/${uid}/aiSettings/preferences`;
    const ref = doc(db, 'users', uid, 'aiSettings', 'preferences');

    let exists = false;
    try {
      exists = (await getDoc(ref)).exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    try {
      if (exists) {
        await updateDoc(ref, {
          theme: payload.theme,
          modelTier: payload.modelTier,
          defaultMode: payload.defaultMode,
          responseStyle: payload.responseStyle,
          memoryEnabled: payload.memoryEnabled,
          showTimestamps: payload.showTimestamps,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  });
}

export function subscribeToCloudAISettings(
  uid: string,
  onSettings: (settings: AISettings | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid, 'aiSettings', 'preferences'),
    (snap) => {
      if (!snap.exists()) {
        onSettings(null);
        return;
      }
      const d = snap.data();
      onSettings({
        theme: VALIDATION_LIMITS.aiThemes.includes(String(d.theme))
          ? (d.theme as AISettings['theme'])
          : 'dark',
        modelTier: VALIDATION_LIMITS.aiModelTiers.includes(String(d.modelTier))
          ? (d.modelTier as AISettings['modelTier'])
          : 'balanced',
        defaultMode: VALIDATION_LIMITS.aiModes.includes(String(d.defaultMode))
          ? (d.defaultMode as AISettings['defaultMode'])
          : 'general',
        responseStyle: VALIDATION_LIMITS.aiResponseStyles.includes(String(d.responseStyle))
          ? (d.responseStyle as AISettings['responseStyle'])
          : 'balanced',
        memoryEnabled: typeof d.memoryEnabled === 'boolean' ? d.memoryEnabled : true,
        showTimestamps: typeof d.showTimestamps === 'boolean' ? d.showTimestamps : false,
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `users/${uid}/aiSettings/preferences`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}
