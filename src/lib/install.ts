// "Install app" support for the web version (Android / Windows / Mac Chrome & Edge; iPhone via Share > Add to Home Screen).
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

let deferred: any = null;
const listeners = new Set<() => void>();
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: any) => {
    e.preventDefault();
    deferred = e;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((f) => f());
  });
}

export function isInstalled() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return true;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

export function isIos() {
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);
}

/** null = cannot offer an install prompt here; otherwise a function that shows the browser's install dialog. */
export function useInstallPrompt(): (() => Promise<void>) | null {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((x) => x + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  if (!deferred) return null;
  return async () => {
    const d = deferred;
    deferred = null;
    await d.prompt();
    await d.userChoice.catch(() => null);
    listeners.forEach((f) => f());
  };
}
