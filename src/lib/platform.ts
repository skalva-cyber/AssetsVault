// Platform glue: secure key/value storage, encrypted-blob storage, file picking, saving/sharing.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { Alert, Platform } from 'react-native';
import { BlobStore, MemoryBlobStore } from '../core/backend';
import { isSealed, sealString, unsealString } from '../core/crypto';
import { fromBase64 } from '../core/util';

export const isWeb = Platform.OS === 'web';

// ---------- encryption at rest (Windows / desktop app) ----------
// The desktop app hands the page a 32-byte device key that Windows protects for the signed-in Windows user
// (Electron safeStorage = DPAPI). With it, everything this app keeps in the browser storage (the family vault,
// the saved session and its data key) is stored AES-256-GCM encrypted. Values written before are read as
// they are and sealed on their next write (see resealStorage).
let atRestKey: Uint8Array | null = null;

export function setAtRestKey(key: Uint8Array | null) {
  atRestKey = key && key.length === 32 ? key : null;
}

/** True when this device keeps its stored data encrypted with a device key. */
export function atRestEncrypted() {
  return !!atRestKey;
}

const sealValue = (v: string) => (atRestKey ? sealString(atRestKey, v) : v);
const unsealValue = (v: string | null) => unsealString(atRestKey, v);

/** Seals values saved before encryption was switched on. */
export function resealStorage() {
  if (!isWeb || !atRestKey) return;
  const ls = globalThis.localStorage;
  if (!ls) return;
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i)!;
    if (!/^(fv\.|secure\.|av\.)/.test(k)) continue;
    const v = ls.getItem(k);
    if (v != null && !isSealed(v)) ls.setItem(k, sealValue(v));
  }
}

/** The desktop app's device key (base64), or null on the website and phones. */
export async function desktopDeviceKey(): Promise<Uint8Array | null> {
  try {
    const b64 = await (globalThis as any).avDesktop?.deviceKey?.();
    return b64 ? fromBase64(String(b64)) : null;
  } catch {
    return null;
  }
}

// ---------- key/value ----------
export const kv = {
  async get(key: string): Promise<string | null> {
    try {
      if (isWeb) return unsealValue(globalThis.localStorage?.getItem(key) ?? null);
      return await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string) {
    try {
      if (isWeb) globalThis.localStorage?.setItem(key, sealValue(value));
      else await AsyncStorage.setItem(key, value);
    } catch (e) {
      console.warn('kv.set failed', e);
    }
  },
  async remove(key: string) {
    try {
      if (isWeb) globalThis.localStorage?.removeItem(key);
      else await AsyncStorage.removeItem(key);
    } catch {}
  },
};

/** Secrets (data key, session, PIN hash): Keychain/Keystore on phones; localStorage on web demo. */
export const secure = {
  async get(key: string) {
    if (isWeb) return kv.get(`secure.${key}`);
    try {
      return await SecureStore.getItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_'));
    } catch {
      return null;
    }
  },
  async set(key: string, value: string) {
    if (isWeb) return kv.set(`secure.${key}`, value);
    await SecureStore.setItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_'), value);
  },
  async remove(key: string) {
    if (isWeb) return kv.remove(`secure.${key}`);
    await SecureStore.deleteItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_'));
  },
};

// ---------- blob store for (encrypted) files ----------
class IdbBlobStore implements BlobStore {
  private db: Promise<IDBDatabase | null>;
  /** Used when IndexedDB is unavailable (private mode, sandboxed preview): files last for the session. */
  private mem = new MemoryBlobStore();
  constructor() {
    this.db = new Promise<IDBDatabase | null>((res) => {
      try {
        const r = indexedDB.open('familyvault-blobs', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('blobs');
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      } catch {
        res(null);
      }
    });
  }
  async put(k: string, b: Uint8Array) {
    if (!(await this.db)) return this.mem.put(k, b);
    await this.tx('readwrite', (s) => s.put(b, k));
  }
  async get(k: string) {
    if (!(await this.db)) return this.mem.get(k);
    const v = await this.tx<any>('readonly', (s) => s.get(k));
    return v ? new Uint8Array(v) : undefined;
  }
  async delete(k: string) {
    if (!(await this.db)) return this.mem.delete(k);
    await this.tx('readwrite', (s) => s.delete(k));
  }
  async keys() {
    if (!(await this.db)) return this.mem.keys();
    return (await this.tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).map(String);
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = (await this.db)!;
    return new Promise((res, rej) => {
      const req = fn(db.transaction('blobs', mode).objectStore('blobs'));
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
}

class FsBlobStore implements BlobStore {
  private fs = require('expo-file-system') as typeof import('expo-file-system');
  private dir() {
    const d = new this.fs.Directory(this.fs.Paths.document, 'vault');
    if (!d.exists) d.create({ intermediates: true });
    return d;
  }
  private file(k: string) {
    return new this.fs.File(this.dir(), k.replace(/[^A-Za-z0-9._-]/g, '_'));
  }
  async put(k: string, b: Uint8Array) {
    const f = this.file(k);
    if (!f.exists) f.create();
    f.write(b);
  }
  async get(k: string) {
    const f = this.file(k);
    return f.exists ? new Uint8Array(await f.bytes()) : undefined;
  }
  async delete(k: string) {
    const f = this.file(k);
    if (f.exists) f.delete();
  }
  async keys() {
    return this.dir().list().map((x: any) => x.name);
  }
}

export function makeBlobStore(): BlobStore {
  return isWeb ? new IdbBlobStore() : new FsBlobStore();
}

// ---------- picking files ----------
export interface PickedFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

async function readUri(uri: string, webFile?: File): Promise<Uint8Array> {
  if (webFile) return new Uint8Array(await webFile.arrayBuffer());
  if (isWeb || uri.startsWith('data:') || uri.startsWith('blob:')) return new Uint8Array(await (await fetch(uri)).arrayBuffer());
  const fs = require('expo-file-system') as typeof import('expo-file-system');
  return new Uint8Array(await new fs.File(uri).bytes());
}

export async function pickDocuments(): Promise<PickedFile[]> {
  const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: ['application/pdf', 'image/*', '*/*'] });
  if (r.canceled) return [];
  return Promise.all(r.assets.map(async (a) => ({ name: a.name, mimeType: a.mimeType ?? guessMime(a.name), bytes: await readUri(a.uri, (a as any).file) })));
}

export async function takePhoto(): Promise<PickedFile | null> {
  if (!isWeb) {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error('Camera permission is needed to scan documents');
  }
  // allowsEditing gives the crop step after capture (document scan with crop).
  const r = await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.8, mediaTypes: ['images'] });
  if (r.canceled) return null;
  const a = r.assets[0];
  return { name: a.fileName ?? `scan-${Date.now()}.jpg`, mimeType: a.mimeType ?? 'image/jpeg', bytes: await readUri(a.uri, (a as any).file) };
}

export async function pickImages(): Promise<PickedFile[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ allowsMultipleSelection: true, quality: 0.8, mediaTypes: ['images'] });
  if (r.canceled) return [];
  return Promise.all(r.assets.map(async (a, i) => ({ name: a.fileName ?? `photo-${i + 1}.jpg`, mimeType: a.mimeType ?? 'image/jpeg', bytes: await readUri(a.uri, (a as any).file) })));
}

export function guessMime(name: string) {
  const ext = name.split('.').pop()?.toLowerCase();
  return (
    { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', heic: 'image/heic', heif: 'image/heif', txt: 'text/plain', csv: 'text/csv', json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip' } as Record<string, string>
  )[ext ?? ''] ?? 'application/octet-stream';
}

// ---------- saving / sharing ----------
export async function saveOrShare(bytes: Uint8Array | string, fileName: string, mimeType: string) {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  if (isWeb) {
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.setAttribute('data-testid', 'download-link');
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 30_000);
    return;
  }
  const fs = require('expo-file-system') as typeof import('expo-file-system');
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  const f = new fs.File(fs.Paths.cache, fileName.replace(/[\\/:*?"<>|]/g, '_'));
  if (f.exists) f.delete();
  f.create();
  f.write(data);
  await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: fileName });
}

/** Object URL for viewing on web (PDF iframe / image). */
export function objectUrl(bytes: Uint8Array, mimeType: string) {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
}

type ConfirmFn = (title: string, message: string, okLabel: string) => Promise<boolean>;
let webConfirm: ConfirmFn | null = null;
/** The app registers an in-app dialog (browser confirm() is blocked in sandboxed previews). */
export function setWebConfirm(fn: ConfirmFn | null) {
  webConfirm = fn;
}

export function confirmAsync(title: string, message: string, okLabel = 'OK'): Promise<boolean> {
  if (isWeb) return webConfirm ? webConfirm(title, message, okLabel) : Promise.resolve(globalThis.confirm ? globalThis.confirm(`${title}\n\n${message}`) : true);
  return new Promise((res) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => res(false) },
      { text: okLabel, style: 'destructive', onPress: () => res(true) },
    ]),
  );
}
