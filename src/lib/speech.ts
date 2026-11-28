// Voice entry: the browser's own speech recognition (Chrome, Edge, Safari, Android, iPhone).
// Nothing is recorded or stored by AssetsVault; the browser turns speech into text.
import type { Lang } from './i18n';
import { isWeb } from './platform';

const LOCALES: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR', zh: 'zh-CN' };

function Recognition(): any {
  if (!isWeb || typeof window === 'undefined') return undefined;
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function canListen(): boolean {
  return !!Recognition();
}

/** Listens once and resolves with what was said. */
export function listenOnce(lang: Lang = 'en'): Promise<string> {
  const R = Recognition();
  if (!R) return Promise.reject(new Error('Voice entry needs Chrome, Edge or Safari. You can type the sentence instead.'));
  return new Promise((resolve, reject) => {
    const r = new R();
    r.lang = LOCALES[lang] ?? 'en-IN';
    r.interimResults = false;
    r.maxAlternatives = 1;
    let done = false;
    r.onresult = (e: any) => {
      done = true;
      resolve(String(e.results?.[0]?.[0]?.transcript ?? '').trim());
    };
    r.onerror = (e: any) => {
      done = true;
      reject(new Error(e?.error === 'not-allowed' ? 'Allow the microphone for this site, then try again.' : 'Did not catch that. Please try again or type it.'));
    };
    r.onend = () => {
      if (!done) reject(new Error('Did not catch that. Please try again or type it.'));
    };
    r.start();
  });
}
