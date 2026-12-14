// Reads the text of a document so the asset form can be filled in for the person.
// PDFs with text are read on the device. Photos are read with Tesseract (open-source OCR) loaded on demand,
// which runs inside the browser: the photo is never uploaded anywhere.
import { extractPdfText } from '../core/statements';
import type { Lang } from './i18n';
import { cdnReachable } from './cdn';
import { isWeb } from './platform';

const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const OCR_LANGS: Partial<Record<Lang, string>> = { hi: 'eng+hin', te: 'eng+tel', ta: 'eng+tam', kn: 'eng+kan', es: 'eng+spa', fr: 'eng+fra', de: 'eng+deu', pt: 'eng+por', zh: 'eng+chi_sim' };

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the photo reader. Check the internet connection, or fill the form by hand.'));
    document.head.appendChild(s);
  });
}

export async function readDocumentText(file: { bytes: Uint8Array; mimeType: string }, lang: Lang = 'en', onProgress?: (pct: number) => void): Promise<string> {
  if (/pdf/i.test(file.mimeType)) {
    const r = await extractPdfText(file.bytes);
    if (r.encrypted) throw new Error('This PDF is password-protected. Open it, save a copy without a password, or fill the form by hand.');
    if (r.text.trim().length > 20) return r.text;
    throw new Error('This PDF is a scan with no text inside. Take a photo of the page instead, or fill the form by hand.');
  }
  if (!/^image\//i.test(file.mimeType)) throw new Error('Choose a PDF or a photo (JPG or PNG).');
  if (!isWeb) throw new Error('Reading photos works in the web and desktop app. You can still attach the photo after saving.');
  if (!(window as any).Tesseract && !(await cdnReachable(TESSERACT))) throw new Error('Could not load the photo reader. Check the internet connection, or fill the form by hand.');
  await loadScript(TESSERACT);
  const T = (window as any).Tesseract;
  const blob = new Blob([file.bytes as any], { type: file.mimeType });
  const res = await T.recognize(blob, OCR_LANGS[lang] ?? 'eng', { logger: (m: any) => m.status === 'recognizing text' && onProgress?.(Math.round(m.progress * 100)) });
  return String(res?.data?.text ?? '');
}
