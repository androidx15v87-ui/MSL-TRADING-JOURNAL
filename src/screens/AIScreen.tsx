import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AudioWaveform,
  Calculator,
  Check,
  ChevronDown,
  Globe,
  ImagePlus,
  Loader2,
  Menu,
  MessageSquarePlus,
  Mic,
  Plus,
  RotateCcw,
  Square,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { NoxIcon } from '../components/NoxIcon';
import { PositionSizer } from '../components/PositionSizer';
import { JarvisMessageItem } from '../components/jarvis/JarvisMessageItem';
import { JarvisSidebar } from '../components/jarvis/JarvisSidebar';
import { NoxVoiceWarRoom, type WarRoomPhase } from '../components/jarvis/NoxVoiceWarRoom';
import {
  JarvisExploreView,
  JarvisMemoryView,
  JarvisProjectsView,
  JarvisSettingsView,
} from '../components/jarvis/JarvisViews';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import {
  StreamInterruptedError,
  StreamingVoiceEngine,
  buildJournalContext,
  extractSpeakableClauses,
  generateFollowUpChips,
  loadAIConversations,
  loadVoiceRate,
  prewarmAIConnection,
  saveAIConversations,
  scheduleSaveAIConversations,
  streamAIChat,
} from '../lib/aiClient';
import {
  JARVIS_MODES,
  JARVIS_MODE_MAP,
  getTierLabel,
  loadAIProjects,
  loadAISettings,
  loadAIUsage,
  recordAIUsage,
  resetAIUsage,
  saveAIProjects,
  saveAISettings,
} from '../lib/aiWorkspace';
import {
  calculateDailyGuardrailStatus,
  calculateJournalSummary,
  generateId,
} from '../lib/calculations';
import { compressImageFile } from '../lib/db';
import type {
  AIAppAction,
  AIAppActionResult,
  AIChatAttachment,
  AIChatMessage,
  AIConversation,
  AIMemoryCategory,
  AIMemoryItem,
  AIMessageFeedback,
  AIModeId,
  AIModelTier,
  AIProject,
  AISectionId,
  AISettings,
  AISourceCitation,
  AIUsageStats,
  JournalState,
} from '../types/journal';

interface AIScreenProps {
  journalState: JournalState;
  memories?: AIMemoryItem[];
  externalSettings?: AISettings;
  externalProjects?: AIProject[];
  externalConversations?: AIConversation[];
  isActive?: boolean;
  onBack?: () => void;
  onAddMemory?: (content: string, category: AIMemoryCategory) => Promise<void> | void;
  onEditMemory?: (id: string, content: string, category: AIMemoryCategory) => Promise<void> | void;
  onDeleteMemory?: (id: string) => Promise<void> | void;
  onSyncSettings?: (settings: AISettings) => void;
  onSyncSaveProject?: (project: AIProject) => void;
  onSyncDeleteProject?: (projectId: string) => void;
  onSyncSaveConversation?: (conv: AIConversation) => void;
  onSyncDeleteConversation?: (convId: string) => void;
  onDraftTradeFromImage?: (att: { dataUrl: string; name: string }, caption: string) => void;
  draftingTrade?: boolean;
  queuedPrompt?: string | null;
  onConsumeQueuedPrompt?: () => void;
  onExecuteAIActions?: (actions: AIAppAction[]) => Promise<AIAppActionResult[]> | AIAppActionResult[];
}

interface LiveStreamState {
  convId: string;
  msgId: string;
  text: string;
  actions: AIAppActionResult[];
  sources: AISourceCitation[];
}

function createEmptyConversation(mode: AIModeId = 'general', projectId?: string): AIConversation {
  return {
    id: generateId(),
    title: 'New conversation',
    messages: [],
    updatedAt: new Date().toISOString(),
    mode,
    projectId,
  };
}

export const AIScreen: React.FC<AIScreenProps> = memo(
  ({
    journalState,
    memories = [],
    externalSettings,
    externalProjects,
    externalConversations,
    isActive = true,
    onBack,
    onAddMemory,
    onEditMemory,
    onDeleteMemory,
    onSyncSettings,
    onSyncSaveProject,
    onSyncDeleteProject,
    onSyncSaveConversation,
    onSyncDeleteConversation,
    onDraftTradeFromImage,
    draftingTrade = false,
    queuedPrompt,
    onConsumeQueuedPrompt,
    onExecuteAIActions,
  }) => {
    const isOnline = useOnlineStatus();

    const [settings, setSettings] = useState<AISettings>(() => externalSettings || loadAISettings());
    const [usage, setUsage] = useState<AIUsageStats>(() => loadAIUsage());
    const [projects, setProjects] = useState<AIProject[]>(() => externalProjects || loadAIProjects());
    const [activeProjectFilter, setActiveProjectFilter] = useState<string | null>(null);
    const [section, setSection] = useState<AISectionId>('chat');

    const [conversations, setConversations] = useState<AIConversation[]>(() => {
      const existing =
        externalConversations && externalConversations.length > 0
          ? externalConversations
          : loadAIConversations();
      const baseSettings = externalSettings || loadAISettings();
      return existing.length > 0 ? existing : [createEmptyConversation(baseSettings.defaultMode)];
    });
    const [activeId, setActiveId] = useState<string>(() => {
      const existing =
        externalConversations && externalConversations.length > 0
          ? externalConversations
          : loadAIConversations();
      return existing[0]?.id || '';
    });

    const [activeMode, setActiveMode] = useState<AIModeId>(
      () => (externalSettings || loadAISettings()).defaultMode
    );
    const [modelTier, setModelTier] = useState<AIModelTier>(
      () => (externalSettings || loadAISettings()).modelTier
    );
    const [webSearch, setWebSearch] = useState(false);
    const [syncContext, setSyncContext] = useState(true);

    const [input, setInput] = useState('');
    const [attachments, setAttachments] = useState<AIChatAttachment[]>([]);
    const [addingImage, setAddingImage] = useState(false);
    const [isDraggingImage, setIsDraggingImage] = useState(false);

    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
    const [modeMenuOpen, setModeMenuOpen] = useState(false);
    const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
    const [threadSearch, setThreadSearch] = useState('');

    const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState('');

    const [isStreaming, setIsStreaming] = useState(false);
    const [streamStatus, setStreamStatus] = useState<string | null>(null);
    const [liveStream, setLiveStream] = useState<LiveStreamState | null>(null);

    const [voiceState, setVoiceState] = useState<'idle' | 'loading' | 'speaking'>('idle');
    const [activeSpeechMsgId, setActiveSpeechMsgId] = useState<string | null>(null);

    const [showScrollToBottom, setShowScrollToBottom] = useState(false);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [sharedId, setSharedId] = useState<string | null>(null);
    const [attachError, setAttachError] = useState<string | null>(null);
    const [attachErrorRetryable, setAttachErrorRetryable] = useState(false);
    const [lightboxImage, setLightboxImage] = useState<{ src: string; name: string } | null>(null);

    const isTouchDevice = useMemo(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return false;
      return window.matchMedia('(pointer: coarse)').matches;
    }, []);

    const abortRef = useRef<AbortController | null>(null);
    const voiceEngineRef = useRef<StreamingVoiceEngine | null>(null);
    const isStreamingRef = useRef(isStreaming);
    isStreamingRef.current = isStreaming;
    const conversationsRef = useRef(conversations);
    conversationsRef.current = conversations;
    const projectsRef = useRef(projects);
    projectsRef.current = projects;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const activeFieldRef = useRef<string | null>(null);

    const streamTextRef = useRef('');
    const streamActionsRef = useRef<AIAppActionResult[]>([]);
    const streamSourcesRef = useRef<AISourceCitation[]>([]);
    const streamStatusRef = useRef<string | null>(null);
    const rafIdRef = useRef<number | null>(null);

    const messagesViewportRef = useRef<HTMLDivElement | null>(null);
    const scrollRafRef = useRef<number | null>(null);
    const imageInputRef = useRef<HTMLInputElement | null>(null);
    const audioClipInputRef = useRef<HTMLInputElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const toolsMenuRef = useRef<HTMLDivElement | null>(null);
    const modeMenuRef = useRef<HTMLDivElement | null>(null);
    const sizerRef = useRef<HTMLDivElement | null>(null);
    const [sizerOpen, setSizerOpen] = useState(false);
    const [startersOpen, setStartersOpen] = useState<boolean>(() => {
      try {
        const raw = localStorage.getItem('nox_starters_expanded_v1');
        return raw === null ? true : raw === '1';
      } catch {
        return true;
      }
    });
    const [followUpsOpen, setFollowUpsOpen] = useState(true);
    const [warRoomOpen, setWarRoomOpen] = useState(false);
    const [warRoomMuted, setWarRoomMuted] = useState(false);
    const [warRoomHandsFree, setWarRoomHandsFree] = useState(false);
    const [warRoomLastUserText, setWarRoomLastUserText] = useState('');
    const [warRoomLastAssistantText, setWarRoomLastAssistantText] = useState('');
    const [warRoomLastActions, setWarRoomLastActions] = useState<AIAppActionResult[]>([]);
    const [warRoomError, setWarRoomError] = useState<string | null>(null);

    const warRoomOpenRef = useRef(warRoomOpen);
    warRoomOpenRef.current = warRoomOpen;
    const warRoomMutedRef = useRef(warRoomMuted);
    warRoomMutedRef.current = warRoomMuted;
    const warRoomHandsFreeRef = useRef(warRoomHandsFree);
    warRoomHandsFreeRef.current = warRoomHandsFree;
    const handleSendRef = useRef<((overrideText?: string, overrideMode?: AIModeId) => Promise<void>) | null>(null);
    const toggleFieldRef = useRef<((field: string) => void) | null>(null);
    const handsFreeTimerRef = useRef<number | null>(null);
    const warRoomVoiceSessionRef = useRef<number | null>(null);
    const warRoomSpokenBufferRef = useRef('');
    const warRoomFirstClauseRef = useRef(true);
    const prevVoiceActiveRef = useRef(false);

    const executeActionsRef = useRef(onExecuteAIActions);
    executeActionsRef.current = onExecuteAIActions;
    const syncSettingsRef = useRef(onSyncSettings);
    syncSettingsRef.current = onSyncSettings;
    const syncSaveProjectRef = useRef(onSyncSaveProject);
    syncSaveProjectRef.current = onSyncSaveProject;
    const syncDeleteProjectRef = useRef(onSyncDeleteProject);
    syncDeleteProjectRef.current = onSyncDeleteProject;
    const syncSaveConvRef = useRef(onSyncSaveConversation);
    syncSaveConvRef.current = onSyncSaveConversation;
    const syncDeleteConvRef = useRef(onSyncDeleteConversation);
    syncDeleteConvRef.current = onSyncDeleteConversation;

    const clearHandsFreeTimer = useCallback(() => {
      if (handsFreeTimerRef.current !== null) {
        window.clearTimeout(handsFreeTimerRef.current);
        handsFreeTimerRef.current = null;
      }
    }, []);

    const handleVoiceFinalText = useCallback((fieldKey: string, transcript: string) => {
      const clean = transcript.trim();
      if (!clean) return;
      if (fieldKey === 'war-room') {
        setWarRoomError(null);
        setWarRoomLastUserText(clean);
        setWarRoomLastAssistantText('');
        setWarRoomLastActions([]);
        void handleSendRef.current?.(clean);
        return;
      }
      setInput((prev) => {
        if (!prev.trim()) return clean;
        const needsSpace = !/\s$/.test(prev);
        return `${prev}${needsSpace ? ' ' : ''}${clean}`;
      });
    }, []);

    const handleVoiceError = useCallback((msg: string) => {
      if (warRoomOpenRef.current) {
        setWarRoomError(msg);
      }
      setAttachErrorRetryable(false);
      setAttachError(msg);
    }, []);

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
      stop: stopVoice,
      cancel: cancelVoice,
    } = useVoiceDictation({
      onFinalText: handleVoiceFinalText,
      onError: handleVoiceError,
    });
    activeFieldRef.current = activeField;
    toggleFieldRef.current = toggleField;

    const activeConversation = useMemo(
      () => conversations.find((c) => c.id === activeId) || conversations[0],
      [conversations, activeId]
    );
    const activeConversationRef = useRef(activeConversation);
    activeConversationRef.current = activeConversation;

    const activeProject = useMemo(
      () =>
        activeConversation?.projectId
          ? projects.find((p) => p.id === activeConversation.projectId) || null
          : null,
      [activeConversation?.projectId, projects]
    );

    const messages = activeConversation?.messages || [];
    const currentModeDef = JARVIS_MODE_MAP[activeMode] || JARVIS_MODES[0];

    useEffect(() => {
      if (!activeId && conversations[0]) {
        setActiveId(conversations[0].id);
      }
    }, [activeId, conversations]);

    useEffect(() => {
      scheduleSaveAIConversations(conversations, 350);
    }, [conversations]);

    useEffect(() => {
      saveAISettings(settings);
      document.documentElement.dataset.appTheme = settings.theme;
    }, [settings]);

    useEffect(() => {
      if (!externalSettings) return;
      setSettings((prev) => {
        if (
          prev.theme === externalSettings.theme &&
          prev.modelTier === externalSettings.modelTier &&
          prev.defaultMode === externalSettings.defaultMode &&
          prev.responseStyle === externalSettings.responseStyle &&
          prev.memoryEnabled === externalSettings.memoryEnabled &&
          prev.showTimestamps === externalSettings.showTimestamps
        ) {
          return prev;
        }
        return externalSettings;
      });
      setModelTier(externalSettings.modelTier);
    }, [externalSettings]);

    useEffect(() => {
      saveAIProjects(projects);
    }, [projects]);

    useEffect(() => {
      if (!externalProjects) return;
      setProjects((prev) => (prev === externalProjects ? prev : externalProjects));
    }, [externalProjects]);

    useEffect(() => {
      if (!externalConversations || isStreamingRef.current) return;
      if (externalConversations.length === 0) return;
      setConversations((prev) => {
        if (prev === externalConversations) return prev;
        // Preserve local base64 image attachments stripped by cloud sync
        const localMsgAtts = new Map<string, AIChatAttachment[]>();
        for (const c of prev) {
          for (const m of c.messages) {
            if (m.attachments && m.attachments.length > 0) {
              localMsgAtts.set(`${c.id}:${m.id}`, m.attachments);
            }
          }
        }
        const merged = externalConversations.map((rc) => ({
          ...rc,
          messages: rc.messages.map((rm) => {
            if (rm.attachments && rm.attachments.length > 0) return rm;
            const localAtt = localMsgAtts.get(`${rc.id}:${rm.id}`);
            return localAtt ? { ...rm, attachments: localAtt } : rm;
          }),
        }));
        const remoteIds = new Set(merged.map((c) => c.id));
        const localEmpty = prev.filter((c) => !remoteIds.has(c.id) && c.messages.length === 0);
        return [...localEmpty, ...merged];
      });
    }, [externalConversations]);

    useEffect(() => {
      const flush = () => saveAIConversations(conversationsRef.current);
      window.addEventListener('beforeunload', flush);
      return () => {
        window.removeEventListener('beforeunload', flush);
        flush();
      };
    }, []);

    useEffect(() => {
      const engine = new StreamingVoiceEngine(({ loading, speaking }) => {
        if (speaking) {
          prevVoiceActiveRef.current = true;
          setVoiceState('speaking');
        } else if (loading) {
          prevVoiceActiveRef.current = true;
          setVoiceState('loading');
        } else {
          const wasActive = prevVoiceActiveRef.current;
          prevVoiceActiveRef.current = false;
          setVoiceState('idle');
          setActiveSpeechMsgId(null);
          if (
            wasActive &&
            warRoomOpenRef.current &&
            warRoomHandsFreeRef.current &&
            !isStreamingRef.current &&
            !activeFieldRef.current
          ) {
            clearHandsFreeTimer();
            handsFreeTimerRef.current = window.setTimeout(() => {
              handsFreeTimerRef.current = null;
              if (
                warRoomOpenRef.current &&
                warRoomHandsFreeRef.current &&
                !isStreamingRef.current &&
                !activeFieldRef.current
              ) {
                toggleFieldRef.current?.('war-room');
              }
            }, 350);
          }
        }
      });
      engine.setSpeechRate(loadVoiceRate());
      voiceEngineRef.current = engine;
      return () => {
        clearHandsFreeTimer();
        engine.dispose();
        voiceEngineRef.current = null;
      };
    }, [clearHandsFreeTimer]);

    const stopVoicePlayback = useCallback(() => {
      clearHandsFreeTimer();
      prevVoiceActiveRef.current = false;
      warRoomVoiceSessionRef.current = null;
      warRoomSpokenBufferRef.current = '';
      voiceEngineRef.current?.stop();
      setVoiceState('idle');
      setActiveSpeechMsgId(null);
    }, [clearHandsFreeTimer]);

    useEffect(() => {
      if (!isActive) return;
      prewarmAIConnection();
      const timer = window.setInterval(prewarmAIConnection, 18000);
      return () => window.clearInterval(timer);
    }, [isActive]);

    useEffect(() => {
      return () => {
        abortRef.current?.abort();
      };
    }, []);

    useEffect(() => {
      if (!isActive || section !== 'chat' || isTouchDevice) return;
      const id = window.requestAnimationFrame(() => textareaRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }, [isActive, activeId, section, isTouchDevice]);

    useEffect(() => {
      const onFocusInput = () => {
        setSection('chat');
        window.requestAnimationFrame(() => textareaRef.current?.focus());
      };
      window.addEventListener('msl:focus-ai-input', onFocusInput);
      return () => window.removeEventListener('msl:focus-ai-input', onFocusInput);
    }, []);

    useEffect(() => {
      if (!isActive || !queuedPrompt || !queuedPrompt.trim()) return;
      setSection('chat');
      setInput(queuedPrompt);
      onConsumeQueuedPrompt?.();
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    }, [isActive, queuedPrompt, onConsumeQueuedPrompt]);

    // Lock body scroll while J.A.R.V.I.S. full-screen workspace is active
    useEffect(() => {
      if (!isActive) return;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          if (toolsMenuOpen) setToolsMenuOpen(false);
          else if (sizerOpen) setSizerOpen(false);
          else if (modeMenuOpen) setModeMenuOpen(false);
          else if (lightboxImage) setLightboxImage(null);
          else if (mobileDrawerOpen) setMobileDrawerOpen(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => {
        document.body.style.overflow = prevOverflow;
        window.removeEventListener('keydown', onKeyDown);
      };
    }, [isActive, toolsMenuOpen, sizerOpen, modeMenuOpen, lightboxImage, mobileDrawerOpen]);

    // Close floating menus on outside click
    useEffect(() => {
      if (!toolsMenuOpen && !modeMenuOpen && !sizerOpen) return;
      const onDown = (e: MouseEvent) => {
        if (toolsMenuOpen && toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
          setToolsMenuOpen(false);
        }
        if (modeMenuOpen && modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
          setModeMenuOpen(false);
        }
        if (sizerOpen && sizerRef.current && !sizerRef.current.contains(e.target as Node)) {
          setSizerOpen(false);
        }
      };
      document.addEventListener('mousedown', onDown);
      return () => document.removeEventListener('mousedown', onDown);
    }, [toolsMenuOpen, modeMenuOpen, sizerOpen]);

    const sizerContext = useMemo(() => {
      const activeJournal =
        (journalState.journals || []).find((j) => j.id === journalState.activeJournalId) ||
        journalState.journals?.[0] ||
        null;
      const summary = activeJournal
        ? calculateJournalSummary(activeJournal, journalState.trades, journalState.settings)
        : null;
      const initialBalance =
        summary && summary.hasStartingBalance
          ? summary.currentEquity > 0
            ? summary.currentEquity
            : activeJournal?.startingBalance
          : undefined;
      const currency =
        activeJournal?.currency && activeJournal.currency.toUpperCase() !== 'R'
          ? activeJournal.currency
          : journalState.settings?.currency || '$';
      const dailyGuardrail = calculateDailyGuardrailStatus(
        journalState.trades,
        journalState.settings
      );
      return { initialBalance, currency, dailyGuardrail };
    }, [journalState]);

    useEffect(() => {
      try {
        localStorage.setItem('nox_starters_expanded_v1', startersOpen ? '1' : '0');
      } catch {
        // ignore storage errors
      }
    }, [startersOpen]);

    // Auto-expanding multiline composer
    useEffect(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = !input ? '24px' : `${Math.max(24, Math.min(el.scrollHeight, 136))}px`;
    }, [input, isActive, section]);

    const handleViewportScroll = useCallback(() => {
      const viewport = messagesViewportRef.current;
      if (!viewport) return;
      const dist = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      setShowScrollToBottom(dist > 140);
    }, []);

    const scrollToBottomSmooth = useCallback(() => {
      const viewport = messagesViewportRef.current;
      if (!viewport) return;
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' });
    }, []);

    useEffect(() => {
      if (!isActive || section !== 'chat' || scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        const viewport = messagesViewportRef.current;
        if (!viewport) return;
        const dist = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
        if (dist < 180 || !isStreaming) {
          viewport.scrollTop = viewport.scrollHeight;
          setShowScrollToBottom(false);
        }
      });
      return () => {
        if (scrollRafRef.current !== null) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = null;
        }
      };
    }, [isActive, section, messages.length, liveStream?.text, isStreaming]);

    const resolveJournalSnapshot = useCallback(
      (promptText?: string) =>
        syncContext
          ? buildJournalContext(journalState, settings.memoryEnabled ? memories : undefined, {
              mode: modelTier === 'deep' ? 'deep' : 'fast',
              prompt: promptText,
            })
          : undefined,
      [syncContext, journalState, settings.memoryEnabled, memories, modelTier]
    );

    const processImageFiles = useCallback(async (files: File[]) => {
      if (files.length === 0) return;
      setAttachError(null);
      setAttachErrorRetryable(false);
      setAddingImage(true);
      try {
        const processed = await Promise.all(files.slice(0, 4).map((f) => compressImageFile(f)));
        const mapped: AIChatAttachment[] = processed.map((item) => ({
          id: item.id,
          name: item.name,
          mimeType: 'image/jpeg',
          dataUrl: item.dataUrl,
        }));
        setAttachments((prev) => [...prev, ...mapped].slice(0, 4));
      } catch (err) {
        setAttachError(err instanceof Error ? err.message : 'Could not attach image.');
      } finally {
        setAddingImage(false);
      }
    }, []);

    const handleAttachImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const picked = e.target.files ? Array.from(e.target.files) : [];
      e.target.value = '';
      if (picked.length > 0) await processImageFiles(picked);
    };

    const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = Array.from(e.clipboardData?.items || []);
      const files = items
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((f): f is File => f !== null);
      if (files.length > 0) {
        e.preventDefault();
        await processImageFiles(files);
      }
    };

    const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingImage(false);
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length > 0) await processImageFiles(files);
    };

    const handleUpdateSettings = useCallback((patch: Partial<AISettings>) => {
      const next: AISettings = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      syncSettingsRef.current?.(next);
      if (patch.modelTier) setModelTier(patch.modelTier);
      if (patch.defaultMode) setActiveMode(patch.defaultMode);
    }, []);

    const handleNewChat = useCallback(
      (overrideMode?: AIModeId, projectId?: string) => {
        if (isStreamingRef.current) return;
        stopVoice(true);
        stopVoicePlayback();
        setEditingMsgId(null);
        const nextMode = overrideMode || settings.defaultMode;
        const empty = createEmptyConversation(nextMode, projectId ?? activeProjectFilter ?? undefined);
        setConversations((prev) => [empty, ...prev]);
        setActiveId(empty.id);
        setActiveMode(nextMode);
        if (JARVIS_MODE_MAP[nextMode]?.autoWebSearch) {
          setWebSearch(true);
        }
        setSection('chat');
        setAttachments([]);
        setInput('');
        setAttachError(null);
        setAttachErrorRetryable(false);
      },
      [activeProjectFilter, settings.defaultMode, stopVoice, stopVoicePlayback]
    );

    const handleSelectConversation = useCallback((convId: string) => {
      const target = conversationsRef.current.find((c) => c.id === convId);
      setActiveId(convId);
      if (target?.mode) setActiveMode(target.mode);
      setEditingMsgId(null);
      setAttachError(null);
    }, []);

    const handleDeleteChat = useCallback(
      (id: string) => {
        if (isStreamingRef.current && id === activeConversationRef.current?.id) {
          abortRef.current?.abort();
          setIsStreaming(false);
          setStreamStatus(null);
          setLiveStream(null);
        }
        if (id === activeConversationRef.current?.id) {
          stopVoice(true);
          stopVoicePlayback();
        }
        setConversations((prev) => {
          const remaining = prev.filter((c) => c.id !== id);
          if (remaining.length === 0) {
            const fresh = createEmptyConversation(settings.defaultMode);
            setActiveId(fresh.id);
            return [fresh];
          }
          if (id === activeConversationRef.current?.id) {
            setActiveId(remaining[0].id);
          }
          return remaining;
        });
        syncDeleteConvRef.current?.(id);
      },
      [settings.defaultMode, stopVoice, stopVoicePlayback]
    );

    const handleStop = useCallback(() => {
      abortRef.current?.abort();
      abortRef.current = null;
    }, []);

    const handleSpeakToggle = useCallback(
      (msgId: string, text: string) => {
        if (activeSpeechMsgId === msgId && voiceState !== 'idle') {
          stopVoicePlayback();
          return;
        }
        if (isListening) stopVoice(true);
        const engine = voiceEngineRef.current;
        if (!engine || !text.trim()) return;
        const session = engine.beginSession();
        setActiveSpeechMsgId(msgId);
        const { clauses } = extractSpeakableClauses(text, true, true);
        for (const clause of clauses) {
          engine.enqueueClause(clause, session);
        }
      },
      [activeSpeechMsgId, isListening, stopVoice, stopVoicePlayback, voiceState]
    );

    const commitFinalStreamMessage = useCallback(
      (
        convId: string,
        msgId: string,
        finalText: string,
        finalActions: AIAppActionResult[],
        finalSources: AISourceCitation[],
        flags?: { error?: boolean; interrupted?: boolean }
      ) => {
        let updatedConv: AIConversation | null = null;
        const target = conversationsRef.current.find((c) => c.id === convId);
        if (target) {
          updatedConv = {
            ...target,
            messages: target.messages.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    text: finalText,
                    actions: finalActions.length > 0 ? finalActions : m.actions,
                    sources: finalSources.length > 0 ? finalSources : m.sources,
                    error: flags?.error || false,
                    interrupted: flags?.interrupted || false,
                  }
                : m
            ),
            updatedAt: new Date().toISOString(),
          };
        }
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== convId) return c;
            const nextConv: AIConversation = {
              ...c,
              messages: c.messages.map((m) =>
                m.id === msgId
                  ? {
                      ...m,
                      text: finalText,
                      actions: finalActions.length > 0 ? finalActions : m.actions,
                      sources: finalSources.length > 0 ? finalSources : m.sources,
                      error: flags?.error || false,
                      interrupted: flags?.interrupted || false,
                    }
                  : m
              ),
              updatedAt: updatedConv?.updatedAt || new Date().toISOString(),
            };
            updatedConv = nextConv;
            return nextConv;
          })
        );
        if (updatedConv && updatedConv.messages.length > 0) {
          const toSync = updatedConv;
          window.setTimeout(() => syncSaveConvRef.current?.(toSync), 0);
        }
      },
      []
    );

    const runStreamForHistory = useCallback(
      async (
        convId: string,
        historyForRequest: AIChatMessage[],
        assistantMsgId: string,
        modeForTurn: AIModeId,
        projectForTurn: AIProject | null
      ) => {
        if (activeFieldRef.current) stopVoice(true);
        const latestPrompt =
          [...historyForRequest].reverse().find((m) => m.role === 'user')?.text || '';
        const snapshotForTurn = resolveJournalSnapshot(latestPrompt);

        setIsStreaming(true);
        streamStatusRef.current = 'Analyzing intent…';
        setStreamStatus('Analyzing intent…');
        streamTextRef.current = '';
        streamActionsRef.current = [];
        streamSourcesRef.current = [];
        setLiveStream({ convId, msgId: assistantMsgId, text: '', actions: [], sources: [] });

        clearHandsFreeTimer();
        warRoomSpokenBufferRef.current = '';
        warRoomFirstClauseRef.current = true;
        warRoomVoiceSessionRef.current = null;
        if (warRoomOpenRef.current) {
          setWarRoomError(null);
          setWarRoomLastAssistantText('');
          setWarRoomLastActions([]);
          if (latestPrompt) setWarRoomLastUserText(latestPrompt);
          if (!warRoomMutedRef.current && voiceEngineRef.current) {
            warRoomVoiceSessionRef.current = voiceEngineRef.current.beginSession();
            setActiveSpeechMsgId(assistantMsgId);
          }
        }

        const controller = new AbortController();
        abortRef.current = controller;

        const doFlush = () => {
          setLiveStream({
            convId,
            msgId: assistantMsgId,
            text: streamTextRef.current,
            actions: [...streamActionsRef.current],
            sources: [...streamSourcesRef.current],
          });
        };

        const scheduleRafFlush = () => {
          if (rafIdRef.current !== null) return;
          rafIdRef.current = window.requestAnimationFrame(() => {
            rafIdRef.current = null;
            doFlush();
          });
        };

        const cancelRaf = () => {
          if (rafIdRef.current !== null) {
            window.cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
          }
        };

        let recordedUsage = false;

        try {
          const finalText = await streamAIChat({
            messages: historyForRequest,
            journalContext: snapshotForTurn,
            modelTier,
            assistantMode: modeForTurn,
            responseStyle: settings.responseStyle,
            projectName: projectForTurn?.name,
            projectContext: projectForTurn?.context,
            webSearch: webSearch || Boolean(JARVIS_MODE_MAP[modeForTurn]?.autoWebSearch),
            speakSync: false,
            signal: controller.signal,
            onStatus: (status) => {
              if (streamStatusRef.current !== status) {
                streamStatusRef.current = status;
                setStreamStatus(status);
              }
            },
            onActions: async (actions) => {
              if (!executeActionsRef.current || actions.length === 0) return;
              const results = await executeActionsRef.current(actions);
              if (results.length > 0) {
                streamActionsRef.current = [...streamActionsRef.current, ...results];
                if (warRoomOpenRef.current) {
                  setWarRoomLastActions([...streamActionsRef.current]);
                }
                scheduleRafFlush();
              }
            },
            onSources: (sources) => {
              if (sources.length > 0) {
                streamSourcesRef.current = sources;
                scheduleRafFlush();
              }
            },
            onUsage: (u) => {
              recordedUsage = true;
              setUsage((prev) => recordAIUsage(prev, modeForTurn, u.inputChars, u.outputChars));
            },
            onDelta: (delta) => {
              const wasEmpty = streamTextRef.current.length === 0;
              streamTextRef.current += delta;
              if (streamStatusRef.current !== null) {
                streamStatusRef.current = null;
                setStreamStatus(null);
              }
              if (warRoomOpenRef.current) {
                setWarRoomLastAssistantText(streamTextRef.current);
                if (
                  !warRoomMutedRef.current &&
                  voiceEngineRef.current &&
                  warRoomVoiceSessionRef.current !== null
                ) {
                  warRoomSpokenBufferRef.current += delta;
                  const { clauses, remainder } = extractSpeakableClauses(
                    warRoomSpokenBufferRef.current,
                    warRoomFirstClauseRef.current,
                    false
                  );
                  if (clauses.length > 0) {
                    warRoomFirstClauseRef.current = false;
                    warRoomSpokenBufferRef.current = remainder;
                    const session = warRoomVoiceSessionRef.current;
                    for (const clause of clauses) {
                      voiceEngineRef.current.enqueueClause(clause, session);
                    }
                  }
                }
              }
              if (wasEmpty) {
                cancelRaf();
                doFlush();
              } else {
                scheduleRafFlush();
              }
            },
          });

          const committedText = finalText || streamTextRef.current;
          if (!recordedUsage && committedText) {
            const inChars = historyForRequest.reduce((s, m) => s + m.text.length, 0);
            setUsage((prev) => recordAIUsage(prev, modeForTurn, inChars, committedText.length));
          }
          cancelRaf();
          commitFinalStreamMessage(
            convId,
            assistantMsgId,
            committedText,
            streamActionsRef.current,
            streamSourcesRef.current
          );
          if (warRoomOpenRef.current) {
            setWarRoomLastAssistantText(committedText);
            if (streamActionsRef.current.length > 0) {
              setWarRoomLastActions([...streamActionsRef.current]);
            }
            let queuedSpeech = false;
            if (
              !warRoomMutedRef.current &&
              voiceEngineRef.current &&
              warRoomVoiceSessionRef.current !== null
            ) {
              const tail = warRoomSpokenBufferRef.current.trim();
              if (tail) {
                const { clauses } = extractSpeakableClauses(
                  tail,
                  warRoomFirstClauseRef.current,
                  true
                );
                const session = warRoomVoiceSessionRef.current;
                for (const clause of clauses) {
                  voiceEngineRef.current.enqueueClause(clause, session);
                  queuedSpeech = true;
                }
              }
              warRoomSpokenBufferRef.current = '';
            }
            if (
              warRoomHandsFreeRef.current &&
              !queuedSpeech &&
              !prevVoiceActiveRef.current &&
              !activeFieldRef.current
            ) {
              clearHandsFreeTimer();
              handsFreeTimerRef.current = window.setTimeout(() => {
                handsFreeTimerRef.current = null;
                if (
                  warRoomOpenRef.current &&
                  warRoomHandsFreeRef.current &&
                  !isStreamingRef.current &&
                  !activeFieldRef.current
                ) {
                  toggleFieldRef.current?.('war-room');
                }
              }, 350);
            }
          }
        } catch (err) {
          cancelRaf();
          warRoomVoiceSessionRef.current = null;
          warRoomSpokenBufferRef.current = '';
          const isAborted = (err as Error)?.name === 'AbortError' || controller.signal.aborted;
          if (isAborted) {
            const partial = streamTextRef.current.trim();
            commitFinalStreamMessage(
              convId,
              assistantMsgId,
              partial || 'Generation stopped.',
              streamActionsRef.current,
              streamSourcesRef.current,
              { interrupted: Boolean(partial) }
            );
          } else if (err instanceof StreamInterruptedError) {
            commitFinalStreamMessage(
              convId,
              assistantMsgId,
              err.partialText || streamTextRef.current,
              streamActionsRef.current,
              streamSourcesRef.current,
              { error: true, interrupted: true }
            );
            setAttachErrorRetryable(true);
            setAttachError(err.message);
            if (warRoomOpenRef.current) setWarRoomError(err.message);
          } else {
            const partial = streamTextRef.current.trim();
            const msg = err instanceof Error ? err.message : 'Unable to reach N.O.X.';
            commitFinalStreamMessage(
              convId,
              assistantMsgId,
              partial || msg,
              streamActionsRef.current,
              streamSourcesRef.current,
              { error: true, interrupted: Boolean(partial) }
            );
            if (warRoomOpenRef.current) setWarRoomError(msg);
          }
        } finally {
          cancelRaf();
          abortRef.current = null;
          streamStatusRef.current = null;
          setLiveStream(null);
          setIsStreaming(false);
          setStreamStatus(null);
        }
      },
      [
        clearHandsFreeTimer,
        commitFinalStreamMessage,
        modelTier,
        resolveJournalSnapshot,
        settings.responseStyle,
        stopVoice,
        webSearch,
      ]
    );

    const handleSend = useCallback(
      async (overrideText?: string, overrideMode?: AIModeId) => {
        if (isListening) stopVoice(false);

        const conv = activeConversationRef.current;
        const textToSend = (overrideText ?? input).trim();
        if ((!textToSend && attachments.length === 0) || isStreamingRef.current || !conv) return;

        if (!isOnline) {
          setAttachErrorRetryable(false);
          setAttachError('N.O.X requires an internet connection. Your journal works offline.');
          return;
        }

        const modeForTurn = overrideMode || activeMode;
        const projectForTurn = conv.projectId
          ? projectsRef.current.find((p) => p.id === conv.projectId) || null
          : null;

        stopVoicePlayback();
        setAttachError(null);
        setAttachErrorRetryable(false);
        setEditingMsgId(null);
        setSection('chat');

        const userMsg: AIChatMessage = {
          id: generateId(),
          role: 'user',
          text: textToSend || 'Analyze the attached image.',
          attachments: attachments.length > 0 ? [...attachments] : undefined,
          createdAt: new Date().toISOString(),
          mode: modeForTurn,
        };

        const assistantMsgId = generateId();
        const assistantPlaceholder: AIChatMessage = {
          id: assistantMsgId,
          role: 'model',
          text: '',
          createdAt: new Date().toISOString(),
          mode: modeForTurn,
          modelTier,
        };

        const updatedHistory = [...conv.messages, userMsg];
        const nextTitle =
          conv.messages.length === 0
            ? userMsg.text.slice(0, 44) + (userMsg.text.length > 44 ? '…' : '')
            : conv.title;

        setConversations((prev) =>
          prev.map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  title: nextTitle,
                  mode: modeForTurn,
                  messages: [...updatedHistory, assistantPlaceholder],
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );

        if (!overrideText) setInput('');
        setAttachments([]);

        await runStreamForHistory(conv.id, updatedHistory, assistantMsgId, modeForTurn, projectForTurn);
      },
      [
        activeMode,
        attachments,
        input,
        isListening,
        isOnline,
        modelTier,
        runStreamForHistory,
        stopVoice,
        stopVoicePlayback,
      ]
    );
    handleSendRef.current = handleSend;

    const handleOpenWarRoom = useCallback(() => {
      prewarmAIConnection();
      setWarRoomError(null);
      setWarRoomLastUserText('');
      setWarRoomLastAssistantText('');
      setWarRoomLastActions([]);
      setWarRoomOpen(true);
    }, []);

    const handleCloseWarRoom = useCallback(() => {
      clearHandsFreeTimer();
      setWarRoomOpen(false);
      if (activeFieldRef.current === 'war-room') {
        cancelVoice();
      }
      stopVoicePlayback();
    }, [cancelVoice, clearHandsFreeTimer, stopVoicePlayback]);

    const handleWarRoomToggleMic = useCallback(() => {
      clearHandsFreeTimer();
      setWarRoomError(null);
      if (voiceState !== 'idle') {
        stopVoicePlayback();
      }
      void toggleField('war-room');
    }, [clearHandsFreeTimer, stopVoicePlayback, toggleField, voiceState]);

    const handleWarRoomStop = useCallback(() => {
      clearHandsFreeTimer();
      if (isStreamingRef.current) handleStop();
      stopVoicePlayback();
    }, [clearHandsFreeTimer, handleStop, stopVoicePlayback]);

    const handleWarRoomToggleMute = useCallback(() => {
      setWarRoomMuted((prev) => {
        const next = !prev;
        if (next) stopVoicePlayback();
        return next;
      });
    }, [stopVoicePlayback]);

    const handleWarRoomQuickCommand = useCallback(
      (prompt: string) => {
        clearHandsFreeTimer();
        setWarRoomError(null);
        setWarRoomLastUserText(prompt);
        setWarRoomLastAssistantText('');
        setWarRoomLastActions([]);
        void handleSend(prompt);
      },
      [clearHandsFreeTimer, handleSend]
    );

    const warRoomPhase: WarRoomPhase = useMemo(() => {
      if (isTranscribing) return 'transcribing';
      if (isListening && activeField === 'war-room') return 'listening';
      if (voiceState === 'speaking') return 'speaking';
      if (isStreaming) return 'thinking';
      if (voiceState === 'loading') return 'speaking';
      return 'idle';
    }, [activeField, isListening, isStreaming, isTranscribing, voiceState]);

    const handleRetryMessage = useCallback(
      async (targetMsgId: string) => {
        if (isStreamingRef.current) return;
        const conv =
          conversationsRef.current.find((c) => c.id === activeId) || conversationsRef.current[0];
        if (!conv) return;

        if (!isOnline) {
          setAttachErrorRetryable(true);
          setAttachError('Reconnect to regenerate this response.');
          return;
        }

        const idx = conv.messages.findIndex((m) => m.id === targetMsgId);
        if (idx <= 0) return;

        const historyBeforeTarget = conv.messages.slice(0, idx);
        const modeForTurn = conv.messages[idx].mode || activeMode;
        const projectForTurn = conv.projectId
          ? projectsRef.current.find((p) => p.id === conv.projectId) || null
          : null;

        setAttachError(null);
        setAttachErrorRetryable(false);
        stopVoicePlayback();

        const freshAssistantId = generateId();
        const freshPlaceholder: AIChatMessage = {
          id: freshAssistantId,
          role: 'model',
          text: '',
          createdAt: new Date().toISOString(),
          mode: modeForTurn,
          modelTier,
        };

        setConversations((prev) =>
          prev.map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  messages: [...historyBeforeTarget, freshPlaceholder],
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );

        await runStreamForHistory(conv.id, historyBeforeTarget, freshAssistantId, modeForTurn, projectForTurn);
      },
      [activeId, activeMode, isOnline, modelTier, runStreamForHistory, stopVoicePlayback]
    );

    const handleStartEdit = useCallback((msgId: string, currentText: string) => {
      if (isStreamingRef.current) return;
      setEditingMsgId(msgId);
      setEditDraft(currentText);
    }, []);

    const handleCancelEdit = useCallback(() => {
      setEditingMsgId(null);
      setEditDraft('');
    }, []);

    const handleSaveEdit = useCallback(
      async (targetUserMsgId: string) => {
        const trimmed = editDraft.trim();
        if (!trimmed || isStreamingRef.current) return;
        if (!isOnline) {
          setAttachError('Reconnect before resending.');
          return;
        }
        const conv =
          conversationsRef.current.find((c) => c.id === activeId) || conversationsRef.current[0];
        if (!conv) return;
        const idx = conv.messages.findIndex((m) => m.id === targetUserMsgId);
        if (idx < 0) return;

        const modeForTurn = conv.messages[idx].mode || activeMode;
        const projectForTurn = conv.projectId
          ? projectsRef.current.find((p) => p.id === conv.projectId) || null
          : null;

        stopVoicePlayback();
        setEditingMsgId(null);
        setEditDraft('');

        const editedUserMsg: AIChatMessage = { ...conv.messages[idx], text: trimmed };
        const updatedHistory = [...conv.messages.slice(0, idx), editedUserMsg];
        const freshAssistantId = generateId();
        const freshPlaceholder: AIChatMessage = {
          id: freshAssistantId,
          role: 'model',
          text: '',
          createdAt: new Date().toISOString(),
          mode: modeForTurn,
          modelTier,
        };

        setConversations((prev) =>
          prev.map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  messages: [...updatedHistory, freshPlaceholder],
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );

        await runStreamForHistory(conv.id, updatedHistory, freshAssistantId, modeForTurn, projectForTurn);
      },
      [activeId, activeMode, editDraft, isOnline, modelTier, runStreamForHistory, stopVoicePlayback]
    );

    const handleCopy = useCallback(async (msgId: string, text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedId(msgId);
        window.setTimeout(() => setCopiedId((cur) => (cur === msgId ? null : cur)), 1600);
      } catch {
        // Ignore
      }
    }, []);

    const handleShare = useCallback(async (msgId: string, text: string) => {
      try {
        if (typeof navigator !== 'undefined' && navigator.share) {
          await navigator.share({ title: 'N.O.X Analysis', text });
        } else {
          await navigator.clipboard.writeText(text);
        }
        setSharedId(msgId);
        window.setTimeout(() => setSharedId((cur) => (cur === msgId ? null : cur)), 1600);
      } catch {
        // Ignore cancelled share sheet
      }
    }, []);

    const handleFeedback = useCallback((msgId: string, fb: AIMessageFeedback) => {
      const target = activeConversationRef.current;
      if (!target) return;
      const updated: AIConversation = {
        ...target,
        messages: target.messages.map((m) =>
          m.id === msgId ? { ...m, feedback: m.feedback === fb ? undefined : fb } : m
        ),
        updatedAt: new Date().toISOString(),
      };
      setConversations((prev) => prev.map((c) => (c.id === target.id ? updated : c)));
      if (updated.messages.length > 0) {
        syncSaveConvRef.current?.(updated);
      }
    }, []);

    const handleOpenLightbox = useCallback((att: { src: string; name: string }) => {
      setLightboxImage(att);
    }, []);

    const handleActivateMode = useCallback((mode: AIModeId) => {
      setActiveMode(mode);
      setModeMenuOpen(false);
      if (JARVIS_MODE_MAP[mode]?.autoWebSearch) {
        setWebSearch(true);
      }
      const target = activeConversationRef.current;
      if (target) {
        const updated: AIConversation = { ...target, mode, updatedAt: new Date().toISOString() };
        setConversations((prev) => prev.map((c) => (c.id === target.id ? updated : c)));
        if (updated.messages.length > 0) {
          syncSaveConvRef.current?.(updated);
        }
      }
      setSection('chat');
    }, []);

    const handleLaunchStarter = useCallback(
      (mode: AIModeId, prompt: string) => {
        setActiveMode(mode);
        if (JARVIS_MODE_MAP[mode]?.autoWebSearch) setWebSearch(true);
        void handleSend(prompt, mode);
      },
      [handleSend]
    );

    const lastMessage = messages[messages.length - 1];
    const prevUserMessage =
      messages.length >= 2 && lastMessage?.role === 'model'
        ? messages[messages.length - 2]
        : undefined;
    const followUpChips = useMemo(() => {
      if (
        isStreaming ||
        !lastMessage ||
        lastMessage.role !== 'model' ||
        lastMessage.error ||
        !lastMessage.text.trim()
      ) {
        return [];
      }
      return generateFollowUpChips(
        prevUserMessage?.text || '',
        lastMessage.text,
        lastMessage.actions,
        Boolean(lastMessage.sources?.length)
      );
    }, [isStreaming, lastMessage, prevUserMessage]);

    const jarvisThemeClass = settings.theme === 'light' ? 'jarvis-light' : 'jarvis-dark';

    return (
      <div
        className={`jarvis-root ${jarvisThemeClass} fixed inset-0 z-50 w-screen h-dvh flex overflow-hidden pt-safe`}
      >
        {/* Left Navigation Rail (Desktop) + Slide-Over Drawer (Mobile) */}
        <JarvisSidebar
          section={section}
          onSelectSection={setSection}
          conversations={conversations}
          activeConversationId={activeConversation?.id}
          projects={projects}
          activeProjectId={activeProjectFilter}
          onSelectProjectFilter={setActiveProjectFilter}
          threadSearch={threadSearch}
          onThreadSearchChange={setThreadSearch}
          onSelectConversation={handleSelectConversation}
          onDeleteConversation={handleDeleteChat}
          onNewChat={() => handleNewChat()}
          isStreaming={isStreaming}
          memoriesCount={memories.length}
          mobileOpen={mobileDrawerOpen}
          onCloseMobile={() => setMobileDrawerOpen(false)}
        />

        {/* Primary Stage */}
        <div
          onDragOver={(e) => {
            if (section !== 'chat') return;
            e.preventDefault();
            setIsDraggingImage(true);
          }}
          onDragLeave={() => setIsDraggingImage(false)}
          onDrop={handleDrop}
          className={`flex-1 min-w-0 flex flex-col h-full bg-[var(--j-bg)] transition ${
            isDraggingImage ? 'ring-2 ring-inset ring-[var(--j-accent)]' : ''
          }`}
        >
          {/* Minimal Compact Header */}
          <header className="shrink-0 h-14 px-3 sm:px-5 border-b border-[var(--j-border)] bg-[var(--j-bg)] flex items-center justify-between gap-2 z-20">
            <div className="flex items-center gap-2 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back to MSL Journal"
                  className="h-9 w-9 sm:w-auto sm:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Journal</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open menu and conversations"
                className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-xl text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="relative min-w-0" ref={modeMenuRef}>
                <button
                  type="button"
                  onClick={() => setModeMenuOpen((v) => !v)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-2 sm:px-2.5 hover:bg-[var(--j-surface)] transition max-w-full"
                >
                  <NoxIcon className="w-5 h-5" />
                  <span className="font-display text-sm font-bold tracking-[0.14em] uppercase text-[var(--j-text)] whitespace-nowrap">
                    N.O.X
                  </span>
                  <span className="hidden sm:inline text-xs text-[var(--j-text-muted)] truncate">
                    · {currentModeDef.shortName}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--j-text-muted)] shrink-0" />
                </button>

                <AnimatePresence>
                  {modeMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.97 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute top-full left-0 mt-1.5 w-64 rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-elevated)] p-1.5 shadow-2xl z-40 space-y-0.5 origin-top-left"
                    >
                      {JARVIS_MODES.map((m) => {
                        const active = activeMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleActivateMode(m.id)}
                            className={`w-full rounded-xl px-3 py-2 text-left transition ${
                              active
                                ? 'bg-[var(--j-accent-soft)] text-[var(--j-text)]'
                                : 'text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold">{m.name}</span>
                              {active && <Check className="w-3.5 h-3.5 text-[var(--j-accent)]" />}
                            </div>
                            <p className="text-[11px] text-[var(--j-text-muted)] truncate">
                              {m.tagline}
                            </p>
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeProject && section === 'chat' && (
                <button
                  type="button"
                  onClick={() => setSection('projects')}
                  className="hidden md:inline-flex text-xs text-[var(--j-accent)] hover:opacity-80 px-2 truncate max-w-[140px]"
                  title="Active project context"
                >
                  {activeProject.name}
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenWarRoom}
                aria-label="Open N.O.X Live Voice War Room"
                title="Live Voice War Room"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-accent-soft)] border border-[var(--j-accent)]/35 px-3 text-xs font-semibold text-[var(--j-accent)] hover:bg-[var(--j-accent)]/20 transition"
              >
                <AudioWaveform className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Live</span>
              </button>

              <button
                type="button"
                onClick={() => handleNewChat()}
                disabled={isStreaming}
                aria-label="New conversation"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3 text-xs font-semibold text-[var(--j-text)] hover:border-[var(--j-border-strong)] disabled:opacity-45 transition"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-[var(--j-accent)]" />
                <span className="hidden sm:inline">New</span>
              </button>
            </div>
          </header>

          {/* Offline Notice */}
          {!isOnline && (
            <div className="shrink-0 px-4 py-2 bg-[var(--j-warning-soft)] border-b border-[var(--j-warning)]/25 flex items-center gap-2 text-xs text-[var(--j-warning)]">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Offline. Reconnect to send new requests. Saved chats remain readable.</span>
            </div>
          )}

          {/* Active Workspace Section */}
          {section === 'explore' && (
            <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              <JarvisExploreView
                activeMode={activeMode}
                onActivateMode={handleActivateMode}
                onLaunchStarter={handleLaunchStarter}
              />
            </main>
          )}

          {section === 'projects' && (
            <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              <JarvisProjectsView
                projects={projects}
                activeProjectId={activeProjectFilter}
                conversations={conversations}
                onCreateProject={(p) => {
                  setProjects((prev) => [p, ...prev]);
                  syncSaveProjectRef.current?.(p);
                }}
                onUpdateProject={(p) => {
                  setProjects((prev) => prev.map((item) => (item.id === p.id ? p : item)));
                  syncSaveProjectRef.current?.(p);
                }}
                onDeleteProject={(id) => {
                  const affected = conversationsRef.current
                    .filter((c) => c.projectId === id)
                    .map((c) => ({ ...c, projectId: undefined, updatedAt: new Date().toISOString() }));
                  setProjects((prev) => prev.filter((p) => p.id !== id));
                  if (activeProjectFilter === id) setActiveProjectFilter(null);
                  syncDeleteProjectRef.current?.(id);
                  if (affected.length > 0) {
                    const affectedMap = new Map(affected.map((c) => [c.id, c]));
                    setConversations((prev) => prev.map((c) => affectedMap.get(c.id) || c));
                    for (const updated of affected) {
                      if (updated.messages.length > 0) {
                        syncSaveConvRef.current?.(updated);
                      }
                    }
                  }
                }}
                onOpenProjectChats={(id) => {
                  setActiveProjectFilter(id);
                  const first = conversations.find((c) => c.projectId === id);
                  if (first) handleSelectConversation(first.id);
                  setSection('chat');
                }}
                onStartChatInProject={(id) => {
                  setActiveProjectFilter(id);
                  handleNewChat(undefined, id);
                }}
              />
            </main>
          )}

          {section === 'memory' && (
            <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              <JarvisMemoryView
                memories={memories}
                memoryEnabled={settings.memoryEnabled}
                onToggleMemoryEnabled={(enabled) => handleUpdateSettings({ memoryEnabled: enabled })}
                onAddMemory={onAddMemory}
                onEditMemory={onEditMemory}
                onDeleteMemory={onDeleteMemory}
              />
            </main>
          )}

          {section === 'settings' && (
            <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
              <JarvisSettingsView
                settings={settings}
                usage={usage}
                onUpdateSettings={handleUpdateSettings}
                onResetUsage={() => setUsage(resetAIUsage())}
              />
            </main>
          )}

          {section === 'chat' && (
            <>
              {/* Messages Feed */}
              <main
                ref={messagesViewportRef}
                onScroll={handleViewportScroll}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5"
              >
                <div className="max-w-3xl mx-auto w-full space-y-6">
                  {messages.length === 0 ? (
                    <motion.div
                      key={`empty-${activeMode}`}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="py-10 sm:py-16 flex flex-col items-center text-center space-y-6"
                    >
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <NoxIcon className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl shadow-xl" variant="full" />
                      </motion.div>

                      <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.26, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-2 max-w-lg"
                      >
                        <p className="font-display text-[11px] font-bold tracking-[0.22em] uppercase text-[var(--j-accent)]">
                          N.O.X · {currentModeDef.name}
                        </p>
                        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--j-text)] [text-wrap:balance]">
                          How can I assist your analysis?
                        </h1>
                        <p className="text-xs sm:text-sm text-[var(--j-text-secondary)] leading-relaxed">
                          {currentModeDef.description}
                        </p>
                      </motion.div>

                      {/* Collapsible Suggestion Accordion */}
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.26, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                        className="w-full rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)]/70 overflow-hidden text-left"
                      >
                        <button
                          type="button"
                          onClick={() => setStartersOpen((v) => !v)}
                          aria-expanded={startersOpen}
                          className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--j-surface)]/70 transition"
                        >
                          <span className="text-xs font-semibold tracking-wide text-[var(--j-text-secondary)]">
                            Suggested prompts{' '}
                            <span className="text-[var(--j-text-muted)] font-normal tabular-nums">
                              · {currentModeDef.starters.length}
                            </span>
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-[var(--j-text-muted)] transition-transform duration-200 ${
                              startersOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        <AnimatePresence initial={false}>
                          {startersOpen && (
                            <motion.div
                              key="starters-panel"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                              <div className="px-3 pb-3 pt-1 border-t border-[var(--j-border)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {currentModeDef.starters.map((s, idx) => (
                                  <motion.button
                                    key={s.title}
                                    type="button"
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{
                                      duration: 0.2,
                                      delay: idx * 0.04,
                                      ease: [0.22, 1, 0.36, 1],
                                    }}
                                    onClick={() => void handleSend(s.prompt)}
                                    className="rounded-xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-3.5 hover:border-[var(--j-accent-border)] hover:bg-[var(--j-surface)] transition text-left space-y-1"
                                  >
                                    <p className="text-xs font-semibold text-[var(--j-text)]">
                                      {s.title}
                                    </p>
                                    <p className="text-xs text-[var(--j-text-muted)] line-clamp-2 leading-relaxed">
                                      {s.prompt}
                                    </p>
                                  </motion.button>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    </motion.div>
                  ) : (
                    <>
                      {messages.map((msg) => {
                        const isStreamingThis = Boolean(
                          isStreaming &&
                            liveStream &&
                            liveStream.convId === activeConversation?.id &&
                            liveStream.msgId === msg.id
                        );
                        return (
                          <JarvisMessageItem
                            key={msg.id}
                            msg={msg}
                            displayText={isStreamingThis ? liveStream!.text : msg.text}
                            displayActions={isStreamingThis ? liveStream!.actions : msg.actions}
                            displaySources={isStreamingThis ? liveStream!.sources : msg.sources}
                            isStreamingThis={isStreamingThis}
                            isAnyStreaming={isStreaming}
                            streamStatus={isStreamingThis ? streamStatus : null}
                            copiedId={copiedId}
                            sharedId={sharedId}
                            voiceState={voiceState}
                            activeSpeechMsgId={activeSpeechMsgId}
                            showTimestamps={settings.showTimestamps}
                            isEditing={editingMsgId === msg.id}
                            editDraft={editingMsgId === msg.id ? editDraft : ''}
                            onEditDraftChange={setEditDraft}
                            onStartEdit={handleStartEdit}
                            onCancelEdit={handleCancelEdit}
                            onSaveEdit={handleSaveEdit}
                            onCopy={handleCopy}
                            onShare={handleShare}
                            onRetry={handleRetryMessage}
                            onFeedback={handleFeedback}
                            onSpeakToggle={handleSpeakToggle}
                            onOpenImage={handleOpenLightbox}
                            onDraftTradeFromImage={onDraftTradeFromImage}
                            draftingTrade={draftingTrade}
                          />
                        );
                      })}

                      {followUpChips.length > 0 && (
                        <motion.div
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                          className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)]/60 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setFollowUpsOpen((v) => !v)}
                            aria-expanded={followUpsOpen}
                            className="w-full min-h-[38px] px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--j-surface)]/60 transition"
                          >
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
                              Suggested follow-ups · {followUpChips.length}
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[var(--j-text-muted)] transition-transform duration-200 ${
                                followUpsOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          <AnimatePresence initial={false}>
                            {followUpsOpen && (
                              <motion.div
                                key="followups-panel"
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                                className="overflow-hidden"
                              >
                                <div className="px-3 pb-3 pt-1.5 border-t border-[var(--j-border)] flex flex-wrap gap-2">
                                  {followUpChips.map((chip, idx) => (
                                    <motion.button
                                      key={chip}
                                      type="button"
                                      initial={{ opacity: 0, y: 4 }}
                                      animate={{ opacity: 1, y: 0 }}
                                      transition={{
                                        duration: 0.18,
                                        delay: idx * 0.035,
                                        ease: [0.22, 1, 0.36, 1],
                                      }}
                                      onClick={() => void handleSend(chip)}
                                      className="min-h-[34px] rounded-xl border border-[var(--j-border)] bg-[var(--j-surface)] px-3 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition text-left"
                                    >
                                      {chip}
                                    </motion.button>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      )}
                    </>
                  )}
                </div>
              </main>

              {/* Floating Composer Area */}
              <div className="relative shrink-0 px-3 sm:px-5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[var(--j-bg)]">
                <AnimatePresence>
                  {showScrollToBottom && messages.length > 0 && (
                    <motion.button
                      key="scroll-bottom"
                      type="button"
                      initial={{ opacity: 0, y: 8, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.9 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      onClick={scrollToBottomSmooth}
                      aria-label="Scroll to latest message"
                      className="absolute -top-10 left-1/2 -translate-x-1/2 h-8 w-8 rounded-full border border-[var(--j-border-strong)] bg-[var(--j-elevated)] text-[var(--j-text)] flex items-center justify-center shadow-lg"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </motion.button>
                  )}
                </AnimatePresence>

                <div className="max-w-3xl mx-auto w-full space-y-2">
                  <input
                    ref={audioClipInputRef}
                    type="file"
                    accept="audio/*"
                    capture="user"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void transcribeAudioFile('ai-prompt', file);
                    }}
                    className="hidden"
                  />
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleAttachImages}
                    className="hidden"
                  />

                  {attachError && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--j-error-soft)] border border-[var(--j-error)]/30 px-3 py-1.5 text-xs text-[var(--j-error)]">
                      <span className="truncate">{attachError}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {attachErrorRetryable && lastMessage?.role === 'model' && (
                          <button
                            type="button"
                            onClick={() => void handleRetryMessage(lastMessage.id)}
                            className="inline-flex items-center gap-1 font-semibold underline"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setAttachError(null);
                            setAttachErrorRetryable(false);
                          }}
                          aria-label="Dismiss error"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {micBlockedField === 'ai-prompt' && !isListening && !isTranscribing && (
                    <div className="rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--j-text-secondary)]">
                      <span>Microphone unavailable here. Upload an audio clip instead.</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => audioClipInputRef.current?.click()}
                          className="rounded-lg bg-[var(--j-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--j-accent-fg)]"
                        >
                          Upload clip
                        </button>
                        <button type="button" onClick={dismissMicFallback} aria-label="Dismiss">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {(isListening || isTranscribing || interimText) && (
                    <div className="rounded-xl border border-[var(--j-accent-border)] bg-[var(--j-accent-soft)] px-3.5 py-2 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div aria-hidden="true" className="flex items-center gap-[2px] h-4 shrink-0">
                          {audioBands.map((level, idx) => (
                            <span
                              key={idx}
                              className="w-[2px] h-4 rounded-full bg-[var(--j-accent)] origin-center transition-transform duration-75"
                              style={{ transform: `scaleY(${Math.max(0.2, level)})` }}
                            />
                          ))}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-semibold text-[var(--j-accent)] tabular-nums">
                            {isTranscribing
                              ? 'Transcribing…'
                              : `Listening · ${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, '0')}`}
                          </p>
                          <p className="text-xs text-[var(--j-text)] truncate">
                            {interimText || 'Speak naturally…'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => cancelVoice()}
                          disabled={isTranscribing}
                          className="text-xs text-[var(--j-text-secondary)] px-2 py-1"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => stopVoice(false)}
                          disabled={isTranscribing}
                          className="rounded-lg bg-[var(--j-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--j-accent-fg)]"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Floating Risk & Lot-Size Calculator Sheet */}
                  <AnimatePresence>
                    {sizerOpen && (
                      <motion.div
                        key="sizer-sheet"
                        ref={sizerRef}
                        initial={{ opacity: 0, y: 12, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.98 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-elevated)] p-3.5 shadow-2xl max-h-[65dvh] overflow-y-auto origin-bottom"
                      >
                        <PositionSizer
                          title="Risk & lot-size calculator"
                          initialBalance={sizerContext.initialBalance}
                          currency={sizerContext.currency}
                          dailyGuardrail={sizerContext.dailyGuardrail}
                          onClose={() => setSizerOpen(false)}
                          onSendToNox={(prompt) => {
                            setSizerOpen(false);
                            void handleSend(prompt);
                          }}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Composer Surface */}
                  <div className="rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] px-3 py-2 transition">
                    {attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pb-2 mb-2 border-b border-[var(--j-border)]">
                        {attachments.map((att) => (
                          <div
                            key={att.id}
                            className="relative h-12 w-16 rounded-lg overflow-hidden border border-[var(--j-border-strong)]"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxImage({ src: att.dataUrl, name: att.name })}
                              className="h-full w-full block"
                            >
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="h-full w-full object-cover"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                              }
                              aria-label={`Remove ${att.name}`}
                              className="absolute top-0.5 right-0.5 h-4 w-4 flex items-center justify-center rounded bg-black/80 text-white"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={input}
                      onFocus={prewarmAIConnection}
                      onChange={(e) => {
                        prewarmAIConnection();
                        setInput(e.target.value);
                      }}
                      onPaste={handlePaste}
                      onKeyDown={(e) => {
                        if (!isTouchDevice && e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder={`Ask N.O.X (${currentModeDef.shortName})…`}
                      aria-label="Message N.O.X"
                      className="w-full min-h-[24px] max-h-[136px] border-0 bg-transparent px-1 py-0.5 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] shadow-none outline-none focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 resize-none leading-6 overflow-y-auto"
                    />

                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 min-w-0">
                        <div ref={toolsMenuRef} className="relative">
                          <button
                            type="button"
                            onClick={() => setToolsMenuOpen((v) => !v)}
                            aria-label="Attach and context options"
                            className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)] transition"
                          >
                            <Plus className={`w-4 h-4 transition-transform ${toolsMenuOpen ? 'rotate-45' : ''}`} />
                          </button>

                          <AnimatePresence>
                            {toolsMenuOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 8, scale: 0.97 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 6, scale: 0.97 }}
                                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                className="absolute bottom-full left-0 mb-2 w-56 rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-elevated)] p-1.5 shadow-2xl z-30 space-y-0.5 origin-bottom-left"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setToolsMenuOpen(false);
                                    imageInputRef.current?.click();
                                  }}
                                  disabled={addingImage || isStreaming}
                                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--j-text)] hover:bg-[var(--j-surface)] transition text-left"
                                >
                                  <ImagePlus className="w-4 h-4 text-[var(--j-accent)] shrink-0" />
                                  <span>Attach chart or image</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setToolsMenuOpen(false);
                                    audioClipInputRef.current?.click();
                                  }}
                                  disabled={isTranscribing || isStreaming}
                                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--j-text)] hover:bg-[var(--j-surface)] transition text-left"
                                >
                                  <Mic className="w-4 h-4 text-[var(--j-accent)] shrink-0" />
                                  <span>Upload audio clip</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setToolsMenuOpen(false);
                                    setSizerOpen(true);
                                  }}
                                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--j-text)] hover:bg-[var(--j-surface)] transition text-left"
                                >
                                  <Calculator className="w-4 h-4 text-[var(--j-accent)] shrink-0" />
                                  <span>Risk &amp; lot-size calculator</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSyncContext((v) => !v);
                                    setToolsMenuOpen(false);
                                  }}
                                  className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--j-text)] hover:bg-[var(--j-surface)] transition text-left"
                                >
                                  <span>Journal snapshot</span>
                                  <span className="text-[11px] font-semibold text-[var(--j-accent)]">
                                    {syncContext ? 'On' : 'Off'}
                                  </span>
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const next: AIModelTier =
                              modelTier === 'fast'
                                ? 'balanced'
                                : modelTier === 'balanced'
                                ? 'deep'
                                : 'fast';
                            setModelTier(next);
                          }}
                          title="Cycle reasoning tier: Fast / Balanced / Deep"
                          className="h-8 rounded-lg px-2.5 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)] transition whitespace-nowrap"
                        >
                          {getTierLabel(modelTier)}
                        </button>

                        <button
                          type="button"
                          onClick={() => setWebSearch((v) => !v)}
                          aria-label={webSearch ? 'Web search enabled' : 'Enable web search'}
                          className={`h-8 inline-flex items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition whitespace-nowrap ${
                            webSearch || currentModeDef.autoWebSearch
                              ? 'text-[var(--j-accent)] bg-[var(--j-accent-soft)]'
                              : 'text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)]'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Search</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSizerOpen((v) => !v)}
                          aria-label="Toggle risk and lot-size calculator"
                          aria-expanded={sizerOpen}
                          title="Risk & lot-size calculator"
                          className={`h-8 inline-flex items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition whitespace-nowrap ${
                            sizerOpen
                              ? 'text-[var(--j-accent)] bg-[var(--j-accent-soft)]'
                              : 'text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)]'
                          }`}
                        >
                          <Calculator className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Size</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleField('ai-prompt')}
                          disabled={isTranscribing || isStreaming}
                          aria-label={isListening ? 'Stop dictation' : 'Start voice dictation'}
                          className={`h-9 w-9 rounded-xl flex items-center justify-center transition ${
                            isListening
                              ? 'bg-[var(--j-error-soft)] text-[var(--j-error)]'
                              : 'text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)]'
                          }`}
                        >
                          {isTranscribing ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : isListening ? (
                            <Square className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Mic className="w-4 h-4" />
                          )}
                        </button>

                        {isStreaming ? (
                          <button
                            type="button"
                            onClick={handleStop}
                            aria-label="Stop generation"
                            className="h-9 w-9 rounded-xl flex items-center justify-center bg-[var(--j-text)] text-[var(--j-bg)] transition"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSend()}
                            disabled={!input.trim() && attachments.length === 0}
                            aria-label="Send message"
                            className="h-9 w-9 rounded-xl flex items-center justify-center bg-[var(--j-accent)] text-[var(--j-accent-fg)] disabled:opacity-35 transition"
                          >
                            <ArrowUp className="w-4 h-4 stroke-[2.4]" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-center text-[10px] text-[var(--j-text-muted)]">
                    N.O.X provides analytical decision support. Verify critical figures and risk parameters.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* N.O.X Live Voice War Room */}
        <NoxVoiceWarRoom
          open={warRoomOpen}
          onClose={handleCloseWarRoom}
          isOnline={isOnline}
          modeLabel={currentModeDef.name}
          phase={warRoomPhase}
          audioBands={audioBands}
          elapsedSeconds={elapsedSeconds}
          interimText={activeField === 'war-room' ? interimText : ''}
          lastUserText={warRoomLastUserText}
          lastAssistantText={warRoomLastAssistantText}
          lastActions={warRoomLastActions}
          streamStatus={streamStatus}
          errorText={warRoomError}
          micBlocked={micBlockedField === 'war-room'}
          muted={warRoomMuted}
          handsFree={warRoomHandsFree}
          onToggleMute={handleWarRoomToggleMute}
          onToggleHandsFree={() => setWarRoomHandsFree((v) => !v)}
          onToggleMic={handleWarRoomToggleMic}
          onStopSpeakingOrStream={handleWarRoomStop}
          onUploadAudioClip={(file) => void transcribeAudioFile('war-room', file)}
          onDismissMicFallback={dismissMicFallback}
          onQuickCommand={handleWarRoomQuickCommand}
        />

        {/* Image Lightbox */}
        {lightboxImage && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
            onClick={() => setLightboxImage(null)}
          >
            <div
              className="relative max-w-4xl max-h-[85dvh] rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-bg-secondary)] p-2"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close image preview"
                className="absolute top-3 right-3 h-9 w-9 flex items-center justify-center rounded-xl bg-black/75 text-white"
              >
                <X className="w-4 h-4" />
              </button>
              <img
                src={lightboxImage.src}
                alt={lightboxImage.name}
                className="max-h-[80dvh] w-auto rounded-xl object-contain"
              />
            </div>
          </div>
        )}
      </div>
    );
  }
);

AIScreen.displayName = 'AIScreen';
