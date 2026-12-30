import React, { useEffect, useMemo, useRef } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Repeat,
  Square,
  Upload,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  AlertCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { NoxIcon } from '../NoxIcon';
import { NOX_EASE } from '../MotionPrimitives';
import type { AIAppActionResult } from '../../types/journal';

export type WarRoomPhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

interface NoxVoiceWarRoomProps {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  modeLabel: string;
  phase: WarRoomPhase;
  audioBands: number[];
  elapsedSeconds: number;
  interimText: string;
  lastUserText: string;
  lastAssistantText: string;
  lastActions: AIAppActionResult[];
  streamStatus: string | null;
  errorText: string | null;
  micBlocked: boolean;
  muted: boolean;
  handsFree: boolean;
  onToggleMute: () => void;
  onToggleHandsFree: () => void;
  onToggleMic: () => void;
  onStopSpeakingOrStream: () => void;
  onUploadAudioClip: (file: File) => void;
  onDismissMicFallback: () => void;
  onQuickCommand: (prompt: string) => void;
}

const QUICK_VOICE_PROMPTS = [
  "What's my weakest session?",
  'Am I tilting today?',
  'Size 1% on Gold, 30 pip stop',
  'Review my last 3 trades',
];

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function cleanCaption(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[#*_~>]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const NoxVoiceWarRoom: React.FC<NoxVoiceWarRoomProps> = ({
  open,
  onClose,
  isOnline,
  modeLabel,
  phase,
  audioBands,
  elapsedSeconds,
  interimText,
  lastUserText,
  lastAssistantText,
  lastActions,
  streamStatus,
  errorText,
  micBlocked,
  muted,
  handsFree,
  onToggleMute,
  onToggleHandsFree,
  onToggleMic,
  onStopSpeakingOrStream,
  onUploadAudioClip,
  onDismissMicFallback,
  onQuickCommand,
}) => {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.code === 'Space' && document.activeElement === document.body) {
        e.preventDefault();
        if (phase === 'thinking' || phase === 'speaking') {
          onStopSpeakingOrStream();
        } else {
          onToggleMic();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, onStopSpeakingOrStream, onToggleMic, phase]);

  // Real microphone audio energy from `audioBands` (16 normalized levels)
  const { avgEnergy, peakEnergy, radialBars } = useMemo(() => {
    const safeBands = audioBands.length > 0 ? audioBands : new Array(16).fill(0);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < safeBands.length; i += 1) {
      const v = Math.max(0, Math.min(1, safeBands[i] || 0));
      sum += v;
      if (v > peak) peak = v;
    }
    const avg = sum / safeBands.length;
    // Mirror 16 bands symmetrically around the full 360° circle (32 bars)
    const mirrored = [...safeBands, ...[...safeBands].reverse()];
    return { avgEnergy: avg, peakEnergy: peak, radialBars: mirrored };
  }, [audioBands]);

  const statusMeta = useMemo(() => {
    switch (phase) {
      case 'listening':
        return {
          label: `LISTENING · ${formatElapsed(elapsedSeconds)}`,
          dot: 'bg-emerald-400',
          text: 'text-emerald-300',
          glow: 'rgba(16, 185, 129, 0.24)',
          ring: 'border-emerald-400/35',
        };
      case 'transcribing':
        return {
          label: 'TRANSCRIBING…',
          dot: 'bg-amber-400',
          text: 'text-amber-300',
          glow: 'rgba(245, 158, 11, 0.20)',
          ring: 'border-amber-400/35',
        };
      case 'thinking':
        return {
          label: (streamStatus || 'THINKING…').toUpperCase(),
          dot: 'bg-sky-400',
          text: 'text-sky-300',
          glow: 'rgba(56, 189, 248, 0.22)',
          ring: 'border-sky-400/35',
        };
      case 'speaking':
        return {
          label: muted ? 'RESPONDING (MUTED)' : 'SPEAKING',
          dot: 'bg-[var(--j-accent)]',
          text: 'text-[var(--j-accent)]',
          glow: 'rgba(56, 189, 248, 0.30)',
          ring: 'border-[var(--j-accent)]/45',
        };
      default:
        return {
          label: 'READY · TAP ORB TO SPEAK',
          dot: 'bg-zinc-400',
          text: 'text-zinc-400',
          glow: 'rgba(148, 163, 184, 0.14)',
          ring: 'border-white/15',
        };
    }
  }, [elapsedSeconds, muted, phase, streamStatus]);

  const cleanedReply = useMemo(() => {
    const cleaned = cleanCaption(lastAssistantText);
    if (cleaned.length <= 220) return cleaned;
    return `…${cleaned.slice(-220).replace(/^\S*\s/, '')}`;
  }, [lastAssistantText]);

  const orbScale =
    phase === 'listening'
      ? 1 + avgEnergy * 0.1 + peakEnergy * 0.06
      : 1;

  const ring1Scale =
    phase === 'listening'
      ? 1.06 + avgEnergy * 0.34
      : phase === 'speaking'
      ? 1.18
      : phase === 'thinking'
      ? 1.12
      : 1.04;

  const ring2Scale =
    phase === 'listening'
      ? 1.2 + peakEnergy * 0.42
      : phase === 'speaking'
      ? 1.36
      : phase === 'thinking'
      ? 1.26
      : 1.12;

  const handlePrimaryAction = () => {
    if (phase === 'thinking' || phase === 'speaking') {
      onStopSpeakingOrStream();
      return;
    }
    if (phase === 'transcribing') return;
    onToggleMic();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="nox-voice-war-room"
          role="dialog"
          aria-modal="true"
          aria-label="N.O.X Live Voice War Room"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: NOX_EASE }}
          className="fixed inset-0 z-[60] flex flex-col justify-between bg-[#050609]/97 backdrop-blur-2xl text-white select-none overflow-hidden"
          style={{
            paddingTop: 'max(env(safe-area-inset-top), 14px)',
            paddingBottom: 'max(env(safe-area-inset-bottom), 18px)',
          }}
        >
          {/* Ambient radial aura */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            animate={{
              opacity: phase === 'idle' ? 0.55 : phase === 'listening' ? 0.95 : 0.8,
            }}
            transition={{ duration: 0.35, ease: NOX_EASE }}
            style={{
              background: `radial-gradient(circle at 50% 42%, ${statusMeta.glow} 0%, rgba(5,6,9,0) 56%)`,
            }}
          />

          {/* Subtle grid depth */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
            }}
          />

          {/* Top Bar */}
          <div className="relative z-10 flex items-center justify-between px-4 sm:px-6 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-xl overflow-hidden border border-white/15 bg-black shrink-0">
                <NoxIcon className="h-full w-full" variant="tight" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold tracking-[0.2em] text-white/95 uppercase">
                    N.O.X War Room
                  </span>
                  <span className="hidden sm:inline-block h-1 w-1 rounded-full bg-white/25" />
                  <span className="hidden sm:inline-block text-[11px] text-zinc-400 truncate">
                    {modeLabel}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">
                  {handsFree ? 'Hands-free loop active' : 'Tap orb to talk · live execution'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Exit War Room"
              className="h-10 w-10 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] flex items-center justify-center text-zinc-300 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Center Stage: Audio-Reactive Eye-Cube + Live Captions */}
          <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-5 gap-6 sm:gap-8">
            {/* Offline notice */}
            {!isOnline && (
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3.5 py-1.5 text-xs text-amber-200">
                <WifiOff className="w-3.5 h-3.5" />
                Offline — reconnect to talk live with N.O.X
              </div>
            )}

            {/* Animated Status Pill */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/10 bg-white/[0.03]">
              <span
                className={`h-2 w-2 rounded-full ${statusMeta.dot} ${
                  phase !== 'idle' ? 'animate-pulse' : ''
                }`}
              />
              <span className={`text-[11px] font-semibold tracking-[0.16em] ${statusMeta.text}`}>
                {statusMeta.label}
              </span>
            </div>

            {/* Interactive Orb Arena */}
            <motion.button
              type="button"
              onClick={handlePrimaryAction}
              disabled={!isOnline && phase === 'idle'}
              aria-label={
                phase === 'listening'
                  ? 'Stop listening and send'
                  : phase === 'thinking' || phase === 'speaking'
                  ? 'Interrupt N.O.X'
                  : 'Start talking to N.O.X'
              }
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35, ease: NOX_EASE }}
              className="relative flex items-center justify-center w-64 h-64 sm:w-80 sm:h-80 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--j-accent)]/60 disabled:opacity-50"
            >
              {/* Outermost pulse ring */}
              <motion.span
                aria-hidden="true"
                className={`absolute inset-4 rounded-full border ${statusMeta.ring}`}
                animate={
                  phase === 'speaking'
                    ? { scale: [1.14, 1.38, 1.14], opacity: [0.45, 0.08, 0.45] }
                    : phase === 'thinking'
                    ? { scale: [1.08, 1.24, 1.08], opacity: [0.4, 0.14, 0.4] }
                    : { scale: ring2Scale, opacity: phase === 'listening' ? 0.18 + peakEnergy * 0.45 : 0.14 }
                }
                transition={
                  phase === 'speaking'
                    ? { duration: 1.5, repeat: Infinity, ease: 'easeInOut' }
                    : phase === 'thinking'
                    ? { duration: 2.0, repeat: Infinity, ease: 'easeInOut' }
                    : { duration: 0.09, ease: 'linear' }
                }
              />

              {/* Mid pulse ring */}
              <motion.span
                aria-hidden="true"
                className={`absolute inset-9 rounded-full border ${statusMeta.ring}`}
                animate={
                  phase === 'speaking'
                    ? { scale: [1.04, 1.2, 1.04], opacity: [0.65, 0.18, 0.65] }
                    : phase === 'thinking'
                    ? { rotate: [0, 360], scale: [1.04, 1.1, 1.04], opacity: [0.5, 0.75, 0.5] }
                    : { scale: ring1Scale, opacity: phase === 'listening' ? 0.28 + avgEnergy * 0.55 : 0.22 }
                }
                transition={
                  phase === 'speaking'
                    ? { duration: 1.15, repeat: Infinity, ease: 'easeInOut' }
                    : phase === 'thinking'
                    ? { duration: 3.4, repeat: Infinity, ease: 'linear' }
                    : { duration: 0.08, ease: 'linear' }
                }
                style={
                  phase === 'thinking'
                    ? { borderTopColor: 'rgba(56, 189, 248, 0.9)', borderRightColor: 'transparent' }
                    : undefined
                }
              />

              {/* Real-time circular audio spectrum bars */}
              <svg
                aria-hidden="true"
                viewBox="0 0 260 260"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {radialBars.map((level, i) => {
                  const angle = (i / radialBars.length) * Math.PI * 2 - Math.PI / 2;
                  const innerR = 82;
                  const dynamicAmp =
                    phase === 'listening'
                      ? Math.max(0.08, Math.min(1, level))
                      : phase === 'speaking'
                      ? 0.28 + 0.28 * Math.sin(i * 0.85)
                      : phase === 'thinking'
                      ? 0.16
                      : 0.05;
                  const barLen = 5 + dynamicAmp * (phase === 'listening' ? 30 : 14);
                  const x1 = 130 + Math.cos(angle) * innerR;
                  const y1 = 130 + Math.sin(angle) * innerR;
                  const x2 = 130 + Math.cos(angle) * (innerR + barLen);
                  const y2 = 130 + Math.sin(angle) * (innerR + barLen);
                  const strokeColor =
                    phase === 'listening'
                      ? 'rgba(52, 211, 153, 0.85)'
                      : phase === 'speaking'
                      ? 'rgba(56, 189, 248, 0.85)'
                      : phase === 'thinking'
                      ? 'rgba(125, 211, 252, 0.55)'
                      : phase === 'transcribing'
                      ? 'rgba(251, 191, 36, 0.7)'
                      : 'rgba(255, 255, 255, 0.16)';
                  return (
                    <line
                      key={i}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={strokeColor}
                      strokeWidth="3"
                      strokeLinecap="round"
                      className={phase === 'speaking' ? 'animate-pulse' : undefined}
                      style={{
                        transition: phase === 'listening' ? 'all 75ms linear' : 'all 220ms ease',
                      }}
                    />
                  );
                })}
              </svg>

              {/* Center Obsidian Eye-Cube */}
              <motion.div
                animate={{
                  scale:
                    phase === 'speaking'
                      ? [1, 1.045, 1]
                      : phase === 'thinking'
                      ? [1, 0.98, 1]
                      : orbScale,
                }}
                transition={
                  phase === 'speaking'
                    ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' }
                    : phase === 'thinking'
                    ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
                    : { duration: 0.08, ease: 'linear' }
                }
                className="relative w-28 h-28 sm:w-36 sm:h-36 rounded-[28px] overflow-hidden border border-white/20 bg-black shadow-[0_0_64px_rgba(0,0,0,0.9)]"
              >
                <NoxIcon className="h-full w-full" variant="full" />
              </motion.div>
            </motion.button>

            {/* Rolling Live Captions & Action Confirmations */}
            <div className="w-full max-w-xl min-h-[108px] flex flex-col items-center justify-start gap-2.5 text-center">
              <AnimatePresence mode="wait">
                {phase === 'listening' && interimText ? (
                  <motion.p
                    key="interim"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: NOX_EASE }}
                    className="text-base sm:text-lg font-medium text-white leading-snug"
                  >
                    “{interimText}”
                  </motion.p>
                ) : phase === 'listening' ? (
                  <motion.p
                    key="listen-hint"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="text-sm text-zinc-400"
                  >
                    Speak naturally — tap the orb when done to send.
                  </motion.p>
                ) : lastAssistantText && (phase === 'speaking' || phase === 'thinking' || phase === 'idle') ? (
                  <motion.div
                    key="reply"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, ease: NOX_EASE }}
                    className="space-y-1.5"
                  >
                    {lastUserText && (
                      <p className="text-xs text-zinc-500 line-clamp-1">You: “{lastUserText}”</p>
                    )}
                    <p className="text-sm sm:text-base text-zinc-100 leading-relaxed line-clamp-3">
                      {cleanedReply}
                    </p>
                  </motion.div>
                ) : lastUserText ? (
                  <motion.p
                    key="user-only"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="text-sm sm:text-base text-zinc-300"
                  >
                    “{lastUserText}”
                  </motion.p>
                ) : (
                  <motion.p
                    key="empty-hint"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="text-sm text-zinc-400 max-w-md"
                  >
                    Size risk, log trades hands-free, or ask about your edge. N.O.X answers out loud and executes live.
                  </motion.p>
                )}
              </AnimatePresence>

              {/* Executed Live Action Badges */}
              {lastActions.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {lastActions.slice(0, 3).map((act, idx) => (
                    <span
                      key={`${act.name}-${idx}`}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                        act.ok
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                          : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      {act.ok ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <AlertCircle className="w-3 h-3 text-rose-400" />
                      )}
                      {act.label}
                    </span>
                  ))}
                </div>
              )}

              {/* Error or Mic-blocked upload fallback */}
              {micBlocked && (
                <div className="mt-1 inline-flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                  <span>Mic access is blocked.</span>
                  <button
                    type="button"
                    onClick={() => uploadInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 font-medium text-white hover:bg-white/25 transition"
                  >
                    <Upload className="w-3 h-3" />
                    Upload clip
                  </button>
                  <button
                    type="button"
                    onClick={onDismissMicFallback}
                    className="text-amber-300/80 hover:text-white px-1"
                  >
                    Dismiss
                  </button>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) onUploadAudioClip(file);
                    }}
                  />
                </div>
              )}

              {errorText && !micBlocked && (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-full px-3 py-1">
                  {errorText}
                </p>
              )}
            </div>
          </div>

          {/* Bottom Dock: Quick Prompts + Controls */}
          <div className="relative z-10 shrink-0 px-4 sm:px-6 space-y-4">
            {/* One-tap quick session commands */}
            <div className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {QUICK_VOICE_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!isOnline || phase === 'thinking' || phase === 'transcribing'}
                  onClick={() => onQuickCommand(prompt)}
                  className="shrink-0 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] hover:border-white/25 px-3.5 py-1.5 text-xs text-zinc-200 transition disabled:opacity-40"
                >
                  {prompt}
                </button>
              ))}
            </div>

            {/* Control Bar */}
            <div className="flex items-center justify-center gap-4 sm:gap-5">
              {/* Mute Voice Output */}
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute N.O.X voice' : 'Mute N.O.X voice'}
                title={muted ? 'Unmute voice' : 'Mute voice'}
                className={`h-12 w-12 rounded-full border flex items-center justify-center transition ${
                  muted
                    ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                    : 'border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                }`}
              >
                {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>

              {/* Primary Talk / Send / Interrupt Orb */}
              <button
                type="button"
                onClick={handlePrimaryAction}
                disabled={phase === 'transcribing' || (!isOnline && phase === 'idle')}
                aria-label={
                  phase === 'listening'
                    ? 'Stop and send'
                    : phase === 'thinking' || phase === 'speaking'
                    ? 'Stop response'
                    : 'Speak to N.O.X'
                }
                className={`h-16 w-16 rounded-full flex items-center justify-center shadow-2xl transition active:scale-95 disabled:opacity-45 ${
                  phase === 'listening'
                    ? 'bg-emerald-500 text-black shadow-emerald-500/40'
                    : phase === 'thinking' || phase === 'speaking'
                    ? 'bg-white text-black'
                    : 'bg-[var(--j-accent)] text-[var(--j-accent-fg)] shadow-sky-500/25'
                }`}
              >
                {phase === 'transcribing' ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : phase === 'listening' || phase === 'thinking' || phase === 'speaking' ? (
                  <Square className="w-5 h-5 fill-current" />
                ) : micBlocked ? (
                  <MicOff className="w-6 h-6" />
                ) : (
                  <Mic className="w-6 h-6" />
                )}
              </button>

              {/* Hands-free Continuous Loop */}
              <button
                type="button"
                onClick={onToggleHandsFree}
                aria-label={handsFree ? 'Disable hands-free mode' : 'Enable hands-free mode'}
                aria-pressed={handsFree}
                title="Hands-free continuous listening"
                className={`h-12 w-12 rounded-full border flex items-center justify-center transition ${
                  handsFree
                    ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200'
                    : 'border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                }`}
              >
                <Repeat className="w-5 h-5" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
