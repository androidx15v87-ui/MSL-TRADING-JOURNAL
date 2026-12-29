import { generateId } from './calculations';
import type {
  AIModeId,
  AIModelTier,
  AIProject,
  AIProjectStatus,
  AIResponseStyle,
  AISettings,
  AIThemeMode,
  AIUsageStats,
} from '../types/journal';

const AI_PROJECTS_KEY = 'jarvis_projects_v1';
const AI_SETTINGS_KEY = 'jarvis_settings_v1';
const AI_USAGE_KEY = 'jarvis_usage_v1';

export interface JarvisModeDefinition {
  id: AIModeId;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  autoWebSearch?: boolean;
  starters: Array<{ title: string; prompt: string }>;
}

export const JARVIS_MODES: JarvisModeDefinition[] = [
  {
    id: 'general',
    name: 'General Intelligence',
    shortName: 'General',
    tagline: 'Balanced reasoning & clarity',
    description:
      'Calm, precise problem-solving across daily decisions, analysis, writing, and live journal control.',
    starters: [
      {
        title: 'Audit current journal performance',
        prompt:
          'Analyze my current trading journal: Net PnL, win rate, payoff ratio, expectancy, and any clear behavioral leak.',
      },
      {
        title: 'Evaluate a decision',
        prompt:
          'Help me decide whether to cut risk in half after a 2-loss streak or stick to fixed 1% risk.',
      },
    ],
  },
  {
    id: 'strategic',
    name: 'Strategic Analyst',
    shortName: 'Strategic',
    tagline: 'Frameworks, risks & tradeoffs',
    description:
      'High-level systems thinking, scenario mapping, assumption testing, and structured decision briefs.',
    starters: [
      {
        title: 'Decision brief: scaling capital',
        prompt:
          'Produce a structured decision brief on scaling from one prop evaluation account to managing multiple funded accounts.',
      },
      {
        title: 'Compare execution systems',
        prompt:
          'Compare discretionary Market Structure trading against strict mechanical checklist execution in a table.',
      },
    ],
  },
  {
    id: 'research',
    name: 'Research Analyst',
    shortName: 'Research',
    tagline: 'Live web grounding & synthesis',
    description:
      'Current macro context, central bank policy, yields, and cited factual summaries using live web search.',
    autoWebSearch: true,
    starters: [
      {
        title: 'Macro & rates brief',
        prompt:
          'Research the latest Federal Reserve stance, US 10Y Treasury yields, and DXY drivers relevant to gold (XAUUSD) and EURUSD.',
      },
      {
        title: 'Key catalysts this week',
        prompt:
          'Check major upcoming high-impact economic releases affecting USD, EUR, GBP, and gold.',
      },
    ],
  },
  {
    id: 'coding',
    name: 'Coding Engineer',
    shortName: 'Coding',
    tagline: 'Architecture, debugging & scripts',
    description:
      'Production-ready TypeScript, Python, Pine Script, and SQL with concise rationale and edge-case checks.',
    starters: [
      {
        title: 'Pine Script risk calculator',
        prompt:
          'Write a clean Pine Script v5 indicator snippet that calculates position size from account balance, risk %, and stop distance.',
      },
      {
        title: 'Review drawdown logic',
        prompt:
          'Write a TypeScript function to compute peak-to-trough max drawdown and longest losing streak from an array of trade R-multiples.',
      },
    ],
  },
  {
    id: 'study',
    name: 'Study Assistant',
    shortName: 'Study',
    tagline: 'Deep understanding & recall',
    description:
      'Clear step-by-step explanations, mental models, worked examples, and targeted comprehension checks.',
    starters: [
      {
        title: 'Explain expectancy intuitively',
        prompt:
          'Teach me mathematical expectancy, profit factor, and risk of ruin step by step with concrete trading examples.',
      },
      {
        title: 'Quiz my execution discipline',
        prompt:
          'Give me 4 sharp scenario questions to test whether I truly follow Market Structure + Liquidity invalidation rules.',
      },
    ],
  },
  {
    id: 'msl',
    name: 'MSL Trading Analyst',
    shortName: 'MSL Analyst',
    tagline: 'Rule-based Market Structure + Liquidity',
    description:
      'Structured setup evaluation across HTF alignment (4H/1H), POI (OB/FVG), 5M MSS + displacement, and strict invalidation.',
    starters: [
      {
        title: 'Evaluate a trade setup',
        prompt:
          'Evaluate this setup under MSL rules: HTF 4H bullish, 1H pulled into an unmitigated demand FVG after sweeping Asia low. 5M has not shifted structure yet. Should I enter?',
      },
      {
        title: 'Pre-session readiness check',
        prompt:
          'Walk me through an objective London session checklist covering HTF bias, liquidity targets, invalidation, and risk discipline.',
      },
    ],
  },
];

export const JARVIS_MODE_MAP: Record<AIModeId, JarvisModeDefinition> = Object.fromEntries(
  JARVIS_MODES.map((m) => [m.id, m])
) as Record<AIModeId, JarvisModeDefinition>;

export const DEFAULT_AI_SETTINGS: AISettings = {
  theme: 'dark',
  modelTier: 'balanced',
  defaultMode: 'general',
  responseStyle: 'balanced',
  memoryEnabled: true,
  showTimestamps: false,
};

export const EMPTY_AI_USAGE: AIUsageStats = {
  totalRequests: 0,
  totalInputChars: 0,
  totalOutputChars: 0,
  byMode: {},
  lastUpdated: new Date().toISOString(),
};

function isValidMode(raw: unknown): raw is AIModeId {
  return typeof raw === 'string' && raw in JARVIS_MODE_MAP;
}

function isValidTier(raw: unknown): raw is AIModelTier {
  return raw === 'fast' || raw === 'balanced' || raw === 'deep';
}

function isValidStyle(raw: unknown): raw is AIResponseStyle {
  return raw === 'concise' || raw === 'balanced' || raw === 'detailed';
}

function isValidTheme(raw: unknown): raw is AIThemeMode {
  return raw === 'dark' || raw === 'light';
}

function isValidProjectStatus(raw: unknown): raw is AIProjectStatus {
  return raw === 'active' || raw === 'paused' || raw === 'completed';
}

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(AI_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    return {
      theme: isValidTheme(parsed.theme) ? parsed.theme : DEFAULT_AI_SETTINGS.theme,
      modelTier: isValidTier(parsed.modelTier) ? parsed.modelTier : DEFAULT_AI_SETTINGS.modelTier,
      defaultMode: isValidMode(parsed.defaultMode)
        ? parsed.defaultMode
        : DEFAULT_AI_SETTINGS.defaultMode,
      responseStyle: isValidStyle(parsed.responseStyle)
        ? parsed.responseStyle
        : DEFAULT_AI_SETTINGS.responseStyle,
      memoryEnabled:
        typeof parsed.memoryEnabled === 'boolean'
          ? parsed.memoryEnabled
          : DEFAULT_AI_SETTINGS.memoryEnabled,
      showTimestamps:
        typeof parsed.showTimestamps === 'boolean'
          ? parsed.showTimestamps
          : DEFAULT_AI_SETTINGS.showTimestamps,
    };
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export function saveAISettings(settings: AISettings): void {
  try {
    localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function loadAIProjects(): AIProject[] {
  try {
    const raw = localStorage.getItem(AI_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is AIProject => Boolean(p && typeof p.name === 'string' && p.name.trim()))
      .map((p) => ({
        id: String(p.id || generateId()),
        name: String(p.name).trim().slice(0, 80),
        description: String(p.description || '').trim().slice(0, 280),
        context: String(p.context || '').trim().slice(0, 2000),
        status: isValidProjectStatus(p.status) ? p.status : 'active',
        createdAt: String(p.createdAt || new Date().toISOString()),
        updatedAt: String(p.updatedAt || p.createdAt || new Date().toISOString()),
      }))
      .slice(0, 30);
  } catch {
    return [];
  }
}

export function saveAIProjects(projects: AIProject[]): void {
  try {
    localStorage.setItem(AI_PROJECTS_KEY, JSON.stringify(projects.slice(0, 30)));
  } catch {
    // Ignore storage errors
  }
}

export function loadAIUsage(): AIUsageStats {
  try {
    const raw = localStorage.getItem(AI_USAGE_KEY);
    if (!raw) return { ...EMPTY_AI_USAGE };
    const parsed = JSON.parse(raw) as Partial<AIUsageStats>;
    return {
      totalRequests: Number.isFinite(parsed.totalRequests) ? Number(parsed.totalRequests) : 0,
      totalInputChars: Number.isFinite(parsed.totalInputChars) ? Number(parsed.totalInputChars) : 0,
      totalOutputChars: Number.isFinite(parsed.totalOutputChars)
        ? Number(parsed.totalOutputChars)
        : 0,
      byMode: parsed.byMode && typeof parsed.byMode === 'object' ? { ...parsed.byMode } : {},
      lastUpdated: String(parsed.lastUpdated || new Date().toISOString()),
    };
  } catch {
    return { ...EMPTY_AI_USAGE };
  }
}

export function recordAIUsage(
  current: AIUsageStats,
  mode: AIModeId,
  inputChars: number,
  outputChars: number
): AIUsageStats {
  const next: AIUsageStats = {
    totalRequests: current.totalRequests + 1,
    totalInputChars: current.totalInputChars + Math.max(0, Math.round(inputChars)),
    totalOutputChars: current.totalOutputChars + Math.max(0, Math.round(outputChars)),
    byMode: {
      ...current.byMode,
      [mode]: (current.byMode[mode] || 0) + 1,
    },
    lastUpdated: new Date().toISOString(),
  };
  try {
    localStorage.setItem(AI_USAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function resetAIUsage(): AIUsageStats {
  const fresh: AIUsageStats = {
    totalRequests: 0,
    totalInputChars: 0,
    totalOutputChars: 0,
    byMode: {},
    lastUpdated: new Date().toISOString(),
  };
  try {
    localStorage.setItem(AI_USAGE_KEY, JSON.stringify(fresh));
  } catch {
    // Ignore storage errors
  }
  return fresh;
}

export function getTierLabel(tier: AIModelTier): string {
  if (tier === 'fast') return 'Fast';
  if (tier === 'deep') return 'Deep';
  return 'Balanced';
}
