// Faster encryption for large files and key unwrapping (plan section 2b).
// Uses the platform's native Web Crypto (crypto.subtle: AES-GCM and PBKDF2), which runs in native code and does
// not hold up the screen, and falls back to the pure-JavaScript @noble code where Web Crypto is missing
// (some React Native builds, old browsers). Both produce exactly the same bytes, so files sealed one way open
// the other way: AES-256-GCM with a 12-byte nonce and the 16-byte tag at the end of the ciphertext.
import { decryptBytes, deriveKey, encryptBytes, Encrypted, KDF_ITERATIONS } from './crypto';
import { fromBase64, randomBytes, toBase64, utf8Encode } from './util';

type Subtle = SubtleCrypto;

let forced: 'noble' | null = null;

/** Tests: force the @noble fallback (as on a device without Web Crypto), or go back to auto. */
export function forceFallback(on: boolean) {
  forced = on ? 'noble' : null;
}

/** The native Web Crypto engine, when this platform has one. */
export function nativeSubtle(): Subtle | null {
  if (forced) return null;
  const c = (globalThis as any).crypto;
  return c?.subtle && typeof c.subtle.importKey === 'function' ? (c.subtle as Subtle) : null;
}

/** Which engine is in use, for the diagnostics screen and tests. */
export function cryptoEngine(): 'webcrypto' | 'noble' {
  return nativeSubtle() ? 'webcrypto' : 'noble';
}

// Web Crypto wants a plain ArrayBuffer-backed view; copy only when the bytes sit in a shared or offset buffer.
function buf(b: Uint8Array): Uint8Array<ArrayBuffer> {
  return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength && b.buffer instanceof ArrayBuffer ? (b as Uint8Array<ArrayBuffer>) : new Uint8Array(b);
}

async function aesKey(s: Subtle, key: Uint8Array, use: KeyUsage) {
  return s.importKey('raw', buf(key), { name: 'AES-GCM' }, false, [use]);
}

/** AES-256-GCM encrypt. Same output as crypto.encryptBytes. */
export async function encryptBytesAsync(key: Uint8Array, plain: Uint8Array): Promise<Encrypted> {
  const s = nativeSubtle();
  if (!s) return encryptBytes(key, plain);
  const nonce = randomBytes(12);
  const ct = await s.encrypt({ name: 'AES-GCM', iv: buf(nonce) }, await aesKey(s, key, 'encrypt'), buf(plain));
  return { nonce: toBase64(nonce), ciphertext: new Uint8Array(ct) };
}

/** AES-256-GCM decrypt. Same result as crypto.decryptBytes; throws on a wrong key or damaged data. */
export async function decryptBytesAsync(key: Uint8Array, nonce: string, ciphertext: Uint8Array): Promise<Uint8Array> {
  const s = nativeSubtle();
  if (!s) return decryptBytes(key, nonce, ciphertext);
  const pt = await s.decrypt({ name: 'AES-GCM', iv: buf(fromBase64(nonce)) }, await aesKey(s, key, 'decrypt'), buf(ciphertext));
  return new Uint8Array(pt);
}

/** PBKDF2-SHA256 with 32-byte output. Same result as crypto.deriveKey. */
export async function deriveKeyAsync(passphrase: string, saltB64: string, iterations = KDF_ITERATIONS): Promise<Uint8Array> {
  const s = nativeSubtle();
  if (!s) return deriveKey(passphrase, saltB64, iterations);
  const base = await s.importKey('raw', buf(utf8Encode(passphrase)), 'PBKDF2', false, ['deriveBits']);
  const bits = await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: buf(fromBase64(saltB64)), iterations }, base, 256);
  return new Uint8Array(bits);
}

/** Same as crypto.unwrapKey ("iterations:nonce:ciphertext"), without freezing the screen while the key is derived. */
export async function unwrapKeyAsync(wrapped: string, passphrase: string, saltB64: string): Promise<Uint8Array> {
  const [it, nonce, ct] = wrapped.split(':');
  const kek = await deriveKeyAsync(passphrase, saltB64, Number(it));
  try {
    return await decryptBytesAsync(kek, nonce, fromBase64(ct));
  } catch {
    throw new Error('Wrong family passphrase');
  }
}
