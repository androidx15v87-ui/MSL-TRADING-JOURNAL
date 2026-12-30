import React, { memo, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Mic,
  Pencil,
  RotateCcw,
  ScanEye,
  Send,
  Share2,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { NoxIcon } from '../NoxIcon';
import { JARVIS_MODE_MAP } from '../../lib/aiWorkspace';
import type {
  AIAppActionResult,
  AIChatMessage,
  AIMessageFeedback,
  AISourceCitation,
} from '../../types/journal';

export interface JarvisMessageItemProps {
  msg: AIChatMessage;
  displayText: string;
  displayActions?: AIAppActionResult[];
  displaySources?: AISourceCitation[];
  isStreamingThis: boolean;
  isAnyStreaming: boolean;
  streamStatus: string | null;
  copiedId: string | null;
  sharedId: string | null;
  voiceState: 'idle' | 'loading' | 'speaking';
  activeSpeechMsgId: string | null;
  showTimestamps: boolean;
  isEditing: boolean;
  editDraft: string;
  onEditDraftChange: (val: string) => void;
  onStartEdit: (msgId: string, currentText: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (msgId: string) => void;
  onCopy: (msgId: string, text: string) => void;
  onShare: (msgId: string, text: string) => void;
  onRetry: (msgId: string) => void;
  onFeedback: (msgId: string, fb: AIMessageFeedback) => void;
  onSpeakToggle: (msgId: string, text: string) => void;
  onOpenImage: (att: { src: string; name: string }) => void;
  onDraftTradeFromImage?: (att: { dataUrl: string; name: string }, caption: string) => void;
  draftingTrade?: boolean;
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const JarvisMessageItem = memo<JarvisMessageItemProps>(
  ({
    msg,
    displayText,
    displayActions,
    displaySources,
    isStreamingThis,
    isAnyStreaming,
    streamStatus,
    copiedId,
    sharedId,
    voiceState,
    activeSpeechMsgId,
    showTimestamps,
    isEditing,
    editDraft,
    onEditDraftChange,
    onStartEdit,
    onCancelEdit,
    onSaveEdit,
    onCopy,
    onShare,
    onRetry,
    onFeedback,
    onSpeakToggle,
    onOpenImage,
    onDraftTradeFromImage,
    draftingTrade,
  }) => {
    const isUser = msg.role === 'user';
    const validAttachments = useMemo(
      () => (msg.attachments || []).filter((att) => Boolean(att.dataUrl)),
      [msg.attachments]
    );

    const isSpeechForThis = activeSpeechMsgId === msg.id && voiceState !== 'idle';
    const isLoadingSpeechForThis = activeSpeechMsgId === msg.id && voiceState === 'loading';
    const isSpeakingThis = activeSpeechMsgId === msg.id && voiceState === 'speaking';
    const modeLabel = msg.mode ? JARVIS_MODE_MAP[msg.mode]?.shortName : null;
    const [sourcesOpen, setSourcesOpen] = useState(false);

    if (isUser) {
      return (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="perf-row flex flex-col items-end gap-1.5 group"
        >
          <div className="max-w-[90%] sm:max-w-[76%] rounded-2xl bg-[var(--j-surface)] border border-[var(--j-border)] px-4 py-3 text-[var(--j-text)]">
            {validAttachments.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {validAttachments.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => onOpenImage({ src: att.dataUrl, name: att.name })}
                    className="group/img relative h-24 w-36 rounded-xl overflow-hidden border border-[var(--j-border-strong)] hover:border-[var(--j-accent)] transition"
                    aria-label={`View ${att.name}`}
                  >
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}

            {isEditing ? (
              <div className="space-y-2.5 min-w-[240px] sm:min-w-[360px]">
                <textarea
                  rows={4}
                  value={editDraft}
                  onChange={(e) => onEditDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (!e.shiftKey && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      if (editDraft.trim() && !isAnyStreaming) onSaveEdit(msg.id);
                    }
                  }}
                  autoFocus
                  placeholder="Edit your message…"
                  className="w-full rounded-xl bg-[var(--j-bg)] border border-[var(--j-border-strong)] px-3 py-2.5 text-sm text-[var(--j-text)] leading-relaxed resize-y outline-none focus:outline-none focus-visible:outline-none focus:border-[var(--j-accent)]"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={onCancelEdit}
                    className="min-h-[34px] rounded-lg px-3 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)] transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveEdit(msg.id)}
                    disabled={!editDraft.trim() || isAnyStreaming}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-accent)] px-3.5 text-xs font-semibold text-[var(--j-accent-fg)] disabled:opacity-45 transition"
                  >
                    <Send className="w-3 h-3" />
                    <span>Save &amp; Send</span>
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {msg.viaVoice && (
                  <div className="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--j-accent)]">
                    <Mic className="w-3 h-3" />
                    <span>Dictated</span>
                  </div>
                )}
                <MarkdownRenderer content={displayText} />
              </div>
            )}
          </div>

          {!isEditing && !isAnyStreaming && (
            <div className="flex items-center gap-1 pr-1 text-[var(--j-text-muted)]">
              {showTimestamps && (
                <span className="text-[11px] tabular-nums mr-1.5">
                  {formatMessageTime(msg.createdAt)}
                </span>
              )}
              {validAttachments.length > 0 && onDraftTradeFromImage && (
                <button
                  type="button"
                  disabled={draftingTrade}
                  onClick={() =>
                    onDraftTradeFromImage(
                      { dataUrl: validAttachments[0].dataUrl, name: validAttachments[0].name },
                      displayText
                    )
                  }
                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[var(--j-accent)] hover:bg-[var(--j-accent-soft)] disabled:opacity-50 transition"
                  aria-label="Draft trade from screenshot"
                >
                  {draftingTrade ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <ScanEye className="w-3 h-3" />
                  )}
                  <span>Draft trade</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onStartEdit(msg.id, displayText)}
                className="min-h-[30px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition"
                aria-label="Edit prompt"
              >
                <Pencil className="w-3 h-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => onCopy(msg.id, displayText)}
                className="min-h-[30px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition"
                aria-label="Copy message"
              >
                {copiedId === msg.id ? (
                  <>
                    <Check className="w-3 h-3 text-[var(--j-success)]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}
        </motion.div>
      );
    }

    // Editorial borderless assistant output on the primary canvas
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="perf-row flex justify-start"
      >
        <div
          className={`w-full rounded-2xl transition-colors ${
            msg.error
              ? 'bg-[var(--j-error-soft)] border border-[var(--j-error)]/30 px-4 py-3.5 text-[var(--j-error)]'
              : 'py-1 px-0.5 sm:px-1 text-[var(--j-text)]'
          }`}
        >
          <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-[var(--j-border)]">
            <div className="flex items-center gap-2 min-w-0">
              <NoxIcon className="w-4 h-4" />
              <span className="font-display text-[12px] font-bold tracking-[0.14em] uppercase text-[var(--j-text)]">
                N.O.X
              </span>
              {modeLabel && (
                <span className="text-[11px] text-[var(--j-text-muted)] truncate">
                  · {modeLabel}
                </span>
              )}
              {isSpeechForThis && (
                <span className="text-[11px] text-[var(--j-accent)]">· Speaking</span>
              )}
              {showTimestamps && (
                <span className="text-[11px] text-[var(--j-text-muted)] tabular-nums">
                  · {formatMessageTime(msg.createdAt)}
                </span>
              )}
            </div>
          </div>

          {displayActions && displayActions.length > 0 && (
            <div className="mb-3 pb-2.5 border-b border-[var(--j-border)] space-y-1">
              {displayActions.map((act, idx) => (
                <div
                  key={`${act.name}-${idx}`}
                  className={`flex items-center gap-1.5 text-xs font-medium ${
                    act.ok ? 'text-[var(--j-success)]' : 'text-[var(--j-error)]'
                  }`}
                >
                  {act.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{act.label}</span>
                </div>
              ))}
            </div>
          )}

          {displayText ? (
            <div>
              <MarkdownRenderer content={displayText} isStreaming={isStreamingThis} />

              {isStreamingThis && (
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[var(--j-text-muted)]">
                  <Loader2 className="w-3 h-3 animate-spin text-[var(--j-accent)]" />
                  <span>{streamStatus || 'Composing response…'}</span>
                </div>
              )}

              {!isStreamingThis && displaySources && displaySources.length > 0 && (
                <div className="mt-3.5 pt-2.5 border-t border-[var(--j-border)]">
                  <button
                    type="button"
                    onClick={() => setSourcesOpen((v) => !v)}
                    aria-expanded={sourcesOpen}
                    className="w-full min-h-[32px] flex items-center justify-between gap-2 text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)] hover:text-[var(--j-text)] transition"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Globe className="w-3 h-3 text-[var(--j-accent)] shrink-0" />
                      <span>Verified Sources · {displaySources.length}</span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        sourcesOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {sourcesOpen && (
                      <motion.div
                        key="sources-panel"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="pt-2 flex flex-wrap gap-2">
                          {displaySources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition max-w-[240px]"
                            >
                              <span className="truncate">{src.title}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-70" />
                            </a>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {!isStreamingThis && (msg.interrupted || msg.error) && (
                <div className="mt-3 pt-2.5 border-t border-[var(--j-error)]/25 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--j-error)]">
                  <span>
                    {msg.interrupted
                      ? 'Connection interrupted mid-response.'
                      : 'Unable to complete response.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRetry(msg.id)}
                    className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--j-error-soft)] border border-[var(--j-error)]/30 px-3 text-xs font-semibold text-[var(--j-text)] transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {!isStreamingThis && (
                <div className="mt-3 pt-1 flex flex-wrap items-center gap-1 text-[var(--j-text-muted)]">
                  <button
                    type="button"
                    onClick={() => onCopy(msg.id, displayText)}
                    className="min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition"
                    aria-label="Copy response"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--j-success)]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>

                  {!isAnyStreaming && (
                    <button
                      type="button"
                      onClick={() => onRetry(msg.id)}
                      className="min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition"
                      aria-label="Regenerate response"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Regenerate</span>
                    </button>
                  )}

                  {!msg.error && (
                    <button
                      type="button"
                      onClick={() => onSpeakToggle(msg.id, displayText)}
                      className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition ${
                        isSpeechForThis
                          ? 'text-[var(--j-accent)] bg-[var(--j-accent-soft)]'
                          : 'hover:text-[var(--j-text)] hover:bg-[var(--j-surface)]'
                      }`}
                      aria-label={isSpeechForThis ? 'Stop voice' : 'Read aloud'}
                    >
                      {isLoadingSpeechForThis ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Preparing…</span>
                        </>
                      ) : isSpeakingThis ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Read</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onShare(msg.id, displayText)}
                    className="min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] transition"
                    aria-label="Share response"
                  >
                    {sharedId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--j-success)]" />
                        <span>Shared</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </>
                    )}
                  </button>

                  {!msg.error && (
                    <div className="flex items-center gap-0.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => onFeedback(msg.id, 'up')}
                        aria-label="Helpful response"
                        className={`h-8 w-8 flex items-center justify-center rounded-lg transition ${
                          msg.feedback === 'up'
                            ? 'text-[var(--j-success)] bg-[var(--j-success-soft)]'
                            : 'hover:text-[var(--j-text)] hover:bg-[var(--j-surface)]'
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onFeedback(msg.id, 'down')}
                        aria-label="Unhelpful response"
                        className={`h-8 w-8 flex items-center justify-center rounded-lg transition ${
                          msg.feedback === 'down'
                            ? 'text-[var(--j-error)] bg-[var(--j-error-soft)]'
                            : 'hover:text-[var(--j-text)] hover:bg-[var(--j-surface)]'
                        }`}
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="py-1 inline-flex items-center gap-2 text-xs text-[var(--j-text-secondary)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--j-accent)]" />
              <span>{streamStatus || 'Analyzing context…'}</span>
            </div>
          )}
        </div>
      </motion.div>
    );
  }
);

JarvisMessageItem.displayName = 'JarvisMessageItem';
