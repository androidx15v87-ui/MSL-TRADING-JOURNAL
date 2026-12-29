import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'compact',
  onInstalled,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstall = async () => {
    const accepted = await install();
    if (accepted) {
      onInstalled?.();
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={handleInstall}
        className={
          variant === 'full'
            ? 'w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[var(--j-accent-soft)] border border-[var(--j-accent-border)] px-4 py-2.5 text-sm font-semibold text-[var(--j-accent)] hover:bg-[var(--j-accent-soft)] active:scale-[0.99] transition whitespace-nowrap'
            : 'min-h-[40px] flex items-center gap-2 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3 py-1.5 text-xs font-semibold text-[var(--j-accent)] hover:border-[var(--j-accent-border)] transition whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install app</span>
      </button>
    );
  }

  if (variant === 'compact' && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={
          variant === 'full'
            ? 'w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-4 py-2.5 text-sm font-semibold text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition whitespace-nowrap'
            : 'min-h-[40px] flex items-center gap-1.5 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3 py-1.5 text-xs font-medium text-[var(--j-text)] hover:border-[var(--j-accent-border)] transition whitespace-nowrap shrink-0'
        }
      >
        {isIOS ? (
          <Share className="w-3.5 h-3.5 shrink-0 text-[var(--j-accent)]" />
        ) : (
          <Smartphone className="w-4 h-4 shrink-0 text-[var(--j-accent)]" />
        )}
        <span>{isIOS ? 'Install on iOS' : 'How to install app'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-md p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl glass-modal p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[var(--j-accent)] uppercase">
                  Home Screen App
                </p>
                <h3 className="mt-1 text-lg font-bold text-[var(--j-text)]">
                  {isIOS ? 'Install on iPhone or iPad' : 'Install MSL Journal'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--j-border)] text-[var(--j-text-muted)] hover:text-[var(--j-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInIframe && (
              <div className="mt-3 rounded-xl border border-[var(--j-warning)]/35 bg-[var(--j-warning-soft)] p-3 text-xs text-[var(--j-warning)] leading-relaxed">
                Browser installation is blocked inside embedded preview frames. Open this page in its own browser tab first.
              </div>
            )}

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-[var(--j-text-secondary)]">
                <li>1. Open this app in Safari (outside any embedded preview).</li>
                <li>2. Tap the Share button in Safari’s toolbar.</li>
                <li>3. Scroll down and tap Add to Home Screen.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-[var(--j-text-secondary)]">
                <li>1. Open this app directly in Chrome or Edge (not inside an embedded preview).</li>
                <li>2. On Android, tap Chrome’s ⋮ menu → Add to Home screen / Install app.</li>
                <li>3. On desktop, click the Install icon in the address bar.</li>
              </ol>
            )}

            <div className="mt-5 flex flex-col gap-2">
              {isInIframe && (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--j-accent)] text-[var(--j-accent-fg)] font-semibold text-sm hover:opacity-90 transition"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Open in full browser tab</span>
                </a>
              )}
              <button
                type="button"
                onClick={handleCopyUrl}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--j-border-strong)] bg-[var(--j-bg-secondary)] text-[var(--j-text)] font-medium text-xs hover:border-[var(--j-accent-border)] transition"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-[var(--j-accent)]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUrl ? 'App URL copied' : 'Copy app URL'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[42px] rounded-xl bg-[var(--j-surface)] text-[var(--j-text)] font-semibold text-sm hover:bg-[var(--j-elevated)] transition"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
