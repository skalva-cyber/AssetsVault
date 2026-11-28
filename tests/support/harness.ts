import { execFileSync } from 'child_process';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { MemoryBackend, MemoryBlobStore } from '../../src/core/backend';
import { DevMailbox } from '../../src/core/email';
import { installQuarterlySchedule } from '../../src/core/quarterly';
import { seedDemo } from '../../src/core/seed';
import { VaultService } from '../../src/core/service';

export class Clock {
  t: number;
  constructor(iso = '2026-11-28T06:00:00Z') {
    this.t = Date.parse(iso);
  }
  now = () => new Date(this.t);
  advance(ms: number) {
    this.t += ms;
  }
  set(iso: string) {
    this.t = Date.parse(iso);
  }
}

export const MIN = 60_000;

/** A shared "cloud": one backend that several devices (services) talk to. */
export function makeCloud(clock = new Clock()) {
  const otps = new Map<string, string>();
  const blobs = new MemoryBlobStore();
  const backend = new MemoryBackend({ blobs, now: () => clock.t, deliverOtp: (e, c) => void otps.set(e, c) });
  const mail = new DevMailbox(() => clock.t);
  return { clock, backend, mail, otps, blobs };
}

export type Cloud = ReturnType<typeof makeCloud>;

/** A device signed in as `email` against the shared cloud. */
export function device(cloud: Cloud) {
  const svc = new VaultService({ backend: cloud.backend.client(), mail: cloud.mail, now: cloud.clock.now, kdfIterations: 1000, appUrl: 'assetsvault://' });
  installQuarterlySchedule(svc);
  return svc;
}

export async function signIn(cloud: Cloud, svc: VaultService, email: string) {
  await svc.requestOtp(email);
  return svc.verifyOtp(email, cloud.otps.get(email.toLowerCase())!);
}

/** Creates a household with Ravi as admin; returns the service. */
export async function newHousehold(cloud: Cloud, email = 'ravi@example.com', name = 'Ravi Kumar family') {
  const svc = device(cloud);
  await signIn(cloud, svc, email);
  await svc.createHousehold({ name, passphrase: 'family-secret-123', admin: { name: 'Ravi', relation: 'Husband', role: 'admin', email } });
  return svc;
}

export async function demoHousehold(cloud = makeCloud()) {
  const svc = await newHousehold(cloud);
  const ids = await seedDemo(svc);
  return { cloud, svc, ids };
}

export function tmpFile(name: string, bytes: Uint8Array | string) {
  const dir = mkdtempSync(join(tmpdir(), 'fv-'));
  const p = join(dir, name);
  writeFileSync(p, bytes);
  return p;
}

/** Extracts text with poppler's pdftotext: proves a real PDF reader can open the file. */
export function pdfText(bytes: Uint8Array): string {
  const p = tmpFile('x.pdf', bytes);
  return execFileSync('pdftotext', ['-layout', p, '-'], { encoding: 'utf8' });
}

export function pdfPages(bytes: Uint8Array): number {
  const p = tmpFile('x.pdf', bytes);
  const out = execFileSync('pdfinfo', [p], { encoding: 'utf8' });
  return Number(/Pages:\s+(\d+)/.exec(out)![1]);
}

/** Opens an .xlsx with openpyxl (independent of the library that wrote it). Returns sheet -> rows. */
export function readXlsxWithOpenpyxl(bytes: Uint8Array): Record<string, (string | number | null)[][]> {
  const p = tmpFile('x.xlsx', bytes);
  const py = `import json,sys,openpyxl\nwb=openpyxl.load_workbook(sys.argv[1])\nprint(json.dumps({ws.title:[[c for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets},default=str))`;
  return JSON.parse(execFileSync('python3', ['-c', py, p], { encoding: 'utf8' }));
}

/** Tests a zip with Info-ZIP `unzip -t` and lists entries. */
export function unzipList(bytes: Uint8Array) {
  const p = tmpFile('x.zip', bytes);
  const test = execFileSync('unzip', ['-t', p], { encoding: 'utf8' });
  const list = execFileSync('unzip', ['-Z1', p], { encoding: 'utf8' }).trim().split('\n');
  return { ok: /No errors detected/.test(test), entries: list };
}
