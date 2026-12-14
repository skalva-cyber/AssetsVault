// End-to-end encryption for documents and backups.
// AES-256-GCM with a random per-household data key. The data key is wrapped with a key
// derived from the family passphrase (PBKDF2-SHA256), so the server only stores ciphertext.
import { gcm } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { fromBase64, randomBytes, toBase64, utf8Decode, utf8Encode } from './util';

export const KDF_ITERATIONS = 100_000;

export interface Encrypted {
  nonce: string;
  ciphertext: Uint8Array;
}

export function generateDataKey(): Uint8Array {
  return randomBytes(32);
}

export function encryptBytes(key: Uint8Array, plain: Uint8Array): Encrypted {
  const nonce = randomBytes(12);
  const ciphertext = gcm(key, nonce).encrypt(plain);
  return { nonce: toBase64(nonce), ciphertext };
}

export function decryptBytes(key: Uint8Array, nonce: string, ciphertext: Uint8Array): Uint8Array {
  return gcm(key, fromBase64(nonce)).decrypt(ciphertext);
}

export function deriveKey(passphrase: string, saltB64: string, iterations = KDF_ITERATIONS): Uint8Array {
  return pbkdf2(sha256, utf8Encode(passphrase), fromBase64(saltB64), { c: iterations, dkLen: 32 });
}

/** Returns "iterations:nonce:ciphertext" (all base64 except iterations). */
export function wrapKey(dataKey: Uint8Array, passphrase: string, saltB64: string, iterations = KDF_ITERATIONS): string {
  const kek = deriveKey(passphrase, saltB64, iterations);
  const { nonce, ciphertext } = encryptBytes(kek, dataKey);
  return `${iterations}:${nonce}:${toBase64(ciphertext)}`;
}

export function unwrapKey(wrapped: string, passphrase: string, saltB64: string): Uint8Array {
  const [it, nonce, ct] = wrapped.split(':');
  const kek = deriveKey(passphrase, saltB64, Number(it));
  try {
    return decryptBytes(kek, nonce, fromBase64(ct));
  } catch {
    throw new Error('Wrong family passphrase');
  }
}

export function newSalt(): string {
  return toBase64(randomBytes(16));
}

/** Salted SHA-256 hash, used for PINs and one-time codes (never stored in plain text). */
export function hashSecret(secret: string, saltB64: string): string {
  const s = fromBase64(saltB64);
  const m = utf8Encode(secret);
  const buf = new Uint8Array(s.length + m.length);
  buf.set(s);
  buf.set(m, s.length);
  let h = sha256(buf);
  for (let i = 0; i < 1000; i++) h = sha256(h);
  return toBase64(h);
}

/** Encrypts a UTF-8 string with a passphrase (used for encrypted JSON backups). */
export function encryptWithPassphrase(text: string, passphrase: string, iterations = KDF_ITERATIONS): string {
  const salt = newSalt();
  const key = deriveKey(passphrase, salt, iterations);
  const { nonce, ciphertext } = encryptBytes(key, utf8Encode(text));
  return JSON.stringify({ format: 'familyvault-encrypted-v1', kdf: 'pbkdf2-sha256', iterations, salt, nonce, data: toBase64(ciphertext) });
}

export function decryptWithPassphrase(payload: string, passphrase: string): Uint8Array {
  const p = JSON.parse(payload);
  if (p.format !== 'familyvault-encrypted-v1') throw new Error('Not an encrypted AssetsVault backup');
  const key = deriveKey(passphrase, p.salt, p.iterations);
  try {
    return decryptBytes(key, p.nonce, fromBase64(p.data));
  } catch {
    throw new Error('Wrong backup passphrase');
  }
}

// ---------- encryption at rest (desktop app) ----------
const SEALED = 'avenc1:';

/** True when a stored value was sealed with sealString. */
export function isSealed(v: string | null | undefined): boolean {
  return !!v && v.startsWith(SEALED);
}

/** Encrypts a stored value with the device key: "avenc1:<nonce>:<ciphertext>" (AES-256-GCM). */
export function sealString(key: Uint8Array, v: string): string {
  const { nonce, ciphertext } = encryptBytes(key, utf8Encode(v));
  return `${SEALED}${nonce}:${toBase64(ciphertext)}`;
}

/** Opens a sealed value; values stored before sealing was switched on come back unchanged. */
export function unsealString(key: Uint8Array | null, v: string | null): string | null {
  if (v == null || !isSealed(v)) return v;
  if (!key) throw new Error('This data is locked to the AssetsVault app on this computer');
  const [nonce, data] = v.slice(SEALED.length).split(':');
  return utf8Decode(decryptBytes(key, nonce, fromBase64(data)));
}
