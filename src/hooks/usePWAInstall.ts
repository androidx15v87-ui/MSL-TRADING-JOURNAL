import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let cachedPromptEvent: BeforeInstallPromptEvent | null = null;
let cachedInstalled = false;
let listenersBound = false;
const promptSubscribers = new Set<() => void>();

function notifySubscribers() {
  for (const fn of promptSubscribers) {
    fn();
  }
}

export function initPWAInstallListeners(): void {
  if (typeof window === 'undefined' || listenersBound) return;
  listenersBound = true;

  cachedInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedPromptEvent = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    cachedInstalled = true;
    cachedPromptEvent = null;
    notifySubscribers();
  });
}

initPWAInstallListeners();

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [isIOS] = useState(() => {
    if (typeof window === 'undefined') return false;
    return /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());
  });
  const [isInIframe] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    initPWAInstallListeners();
    const update = () => setTick((t) => t + 1);
    promptSubscribers.add(update);
    return () => {
      promptSubscribers.delete(update);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!cachedPromptEvent) return false;
    await cachedPromptEvent.prompt();
    const { outcome } = await cachedPromptEvent.userChoice;
    if (outcome === 'accepted') {
      cachedInstalled = true;
      cachedPromptEvent = null;
      notifySubscribers();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(cachedPromptEvent),
    isInstalled: cachedInstalled,
    isIOS,
    isInIframe,
    install,
  };
}
