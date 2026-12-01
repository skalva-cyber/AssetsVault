// A throwaway Postgres 16 with the real Supabase migrations, plus a Backend that talks to it the way
// supabase-js / PostgREST does (same SQL shapes, run as the `authenticated` role with the user's JWT
// claims). Lets the whole VaultService run against the real Row Level Security rules, so permission
// errors that only show up on the cloud vault are caught by tests.
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client } from 'pg';
import { AuthUser, Backend, Row, Table } from '../../src/core/backend';
import { Household } from '../../src/core/types';

const ROOT = join(__dirname, '..', '..', 'supabase');

export function pgAvailable() {
  try {
    return !!pgBin();
  } catch {
    return false;
  }
}

function pgBin() {
  const base = '/usr/lib/postgresql';
  if (!existsSync(base)) return '';
  const v = readdirSync(base).sort().pop();
  return v ? join(base, v, 'bin') : '';
}

export interface PgServer {
  url: string;
  stop(): void;
}

/** Starts Postgres, loads the Supabase stub and every migration in order. */
export async function startPg(port = 55400 + Math.floor(Math.random() * 500)): Promise<PgServer> {
  const bin = pgBin();
  const dir = mkdtempSync(join(tmpdir(), 'avpg-'));
  const asRoot = process.getuid?.() === 0;
  const run = (cmd: string, args: string[]) =>
    asRoot ? execFileSync('runuser', ['-u', 'postgres', '--', join(bin, cmd), ...args], { stdio: 'pipe' }) : execFileSync(join(bin, cmd), args, { stdio: 'pipe' });
  if (asRoot) execFileSync('chown', ['-R', 'postgres', dir]);
  run('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'trust']);
  run('pg_ctl', ['-D', join(dir, 'data'), '-o', `-p ${port} -k ${dir}`, '-l', join(dir, 'log'), '-w', 'start']);
  const url = `postgresql://postgres@localhost:${port}/postgres?host=${encodeURIComponent(dir)}`;
  const c = new Client({ host: dir, port, user: 'postgres', database: 'postgres' });
  await c.connect();
  await c.query(readFileSync(join(ROOT, 'tests', '00_stub_supabase.sql'), 'utf8'));
  for (const f of readdirSync(join(ROOT, 'migrations')).sort()) {
    const sql = readFileSync(join(ROOT, 'migrations', f), 'utf8');
    if (/cron\./.test(sql)) continue; // pg_cron schedules are not part of the data rules
    await c.query(sql);
  }
  await c.end();
  return { url: JSON.stringify({ host: dir, port }), stop: () => run('pg_ctl', ['-D', join(dir, 'data'), '-m', 'fast', 'stop']) };
}

/** What PostgREST would have done silently (no error, but no row changed). */
export interface SilentNoop {
  op: string;
  table: string;
  id: string;
  as: string;
}

const uuidFor = (email: string) => {
  const h = createHash('sha256').update(email).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** One signed-in device. Mirrors src/backend/supabase.ts query by query. */
export class PgBackend implements Backend {
  readonly kind = 'supabase' as const;
  private user: AuthUser | null = null;
  private files = new Map<string, Uint8Array>();
  readonly silent: SilentNoop[] = [];

  constructor(private readonly server: PgServer, private readonly shared: { files: Map<string, Uint8Array> } = { files: new Map() }) {
    this.files = shared.files;
  }

  private async as<T>(fn: (c: Client) => Promise<T>): Promise<T> {
    const { host, port } = JSON.parse(this.server.url);
    const c = new Client({ host, port, user: 'postgres', database: 'postgres' });
    await c.connect();
    try {
      await c.query('begin');
      await c.query('set local role authenticated');
      if (this.user) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: this.user.userId, email: this.user.email, aal: 'aal1' })]);
      const r = await fn(c);
      await c.query('commit');
      return r;
    } catch (e: any) {
      await c.query('rollback').catch(() => undefined);
      throw new Error(e.message);
    } finally {
      await c.end();
    }
  }

  private note(op: string, table: string, id: string, n: number | null) {
    if (!n) this.silent.push({ op, table, id, as: this.user?.email ?? 'anon' });
  }

  async requestOtp() {}
  async verifyOtp(email: string) {
    const e = email.trim().toLowerCase();
    this.user = { userId: uuidFor(e), email: e, token: 'pg' };
    return this.user;
  }
  async signOut() {
    this.user = null;
  }
  currentUser() {
    return this.user;
  }

  async createHousehold(h: Household, admin: Row) {
    await this.as((c) => c.query('select public.create_household($1,$2,$3,$4,$5)', [h.id, h.name, h, admin.id, admin]));
  }

  async updateHousehold(h: Household) {
    const r = await this.as((c) => c.query('update public.households set name=$1, data=$2, updated_at=now() where id=$3', [h.name, h, h.id]));
    this.note('update', 'households', h.id, r.rowCount);
  }

  async myHouseholds(): Promise<Household[]> {
    const r = await this.as((c) => c.query('select data from public.households'));
    return r.rows.map((x) => x.data);
  }

  /** PostgREST upsert of household_access (same options as the app). */
  async grantAccess(householdId: string, email: string) {
    await this.as((c) =>
      c.query(this.grantSql, [householdId, email.trim().toLowerCase()]),
    );
  }
  /** The SQL PostgREST generates for the app's grantAccess call; tests may swap it to prove a fix. */
  grantSql = 'insert into public.household_access (household_id, email) values ($1,$2) on conflict (household_id, email) do nothing';

  async revokeAccess(householdId: string, email: string) {
    const r = await this.as((c) => c.query('delete from public.household_access where household_id=$1 and email=$2', [householdId, email.trim().toLowerCase()]));
    this.note('delete', 'household_access', email, r.rowCount);
  }

  async list<T extends Row>(table: Table, householdId: string): Promise<T[]> {
    const r = await this.as((c) => c.query(`select data from public.${table} where household_id=$1`, [householdId]));
    return r.rows.map((x) => x.data as T);
  }

  async upsert(table: Table, row: Row) {
    return this.upsertMany(table, [row]);
  }

  async upsertMany(table: Table, rows: Row[]) {
    if (!rows.length) return;
    await this.as(async (c) => {
      for (const row of rows) {
        // supabase.ts: members that already exist are saved with UPDATE (see the comment there).
        if (table === 'members' && this.updateMembers) {
          const u = await c.query(`update public.members set data=$1, updated_at=now() where id=$2 and household_id=$3`, [row, row.id, row.householdId]);
          if (u.rowCount) continue;
        }
        await c.query(
          `insert into public.${table} (id, household_id, data, updated_at) values ($1,$2,$3,now())
           on conflict (id) do update set id=excluded.id, household_id=excluded.household_id, data=excluded.data, updated_at=excluded.updated_at`,
          [row.id, row.householdId, row],
        );
      }
    });
  }
  /** Mirrors the members branch in supabase.ts upsertMany. */
  updateMembers = true;

  async remove(table: Table, householdId: string, id: string) {
    const r = await this.as((c) => c.query(`delete from public.${table} where household_id=$1 and id=$2`, [householdId, id]));
    this.note('delete', table, id, r.rowCount);
  }

  async uploadFile(path: string, bytes: Uint8Array) {
    await this.as(async (c) => {
      const ex = await c.query(`select 1 from storage.objects where bucket_id='vault' and name=$1`, [path]);
      if (ex.rowCount) await c.query(`update storage.objects set owner=$2 where bucket_id='vault' and name=$1`, [path, this.user?.userId]);
      else await c.query(`insert into storage.objects (bucket_id, name, owner) values ('vault',$1,$2)`, [path, this.user?.userId]);
    });
    this.files.set(path, bytes.slice());
  }

  async createSignedUrl(path: string) {
    const r = await this.as((c) => c.query(`select 1 from storage.objects where bucket_id='vault' and name=$1`, [path]));
    if (!r.rowCount) throw new Error('Object not found');
    return `pg://${path}`;
  }

  async downloadSigned(url: string) {
    const b = this.files.get(url.slice(5));
    if (!b) throw new Error('Download failed (404)');
    return b.slice();
  }

  async removeFile(path: string) {
    const r = await this.as((c) => c.query(`delete from storage.objects where bucket_id='vault' and name=$1`, [path]));
    this.note('delete', 'storage.objects', path, r.rowCount);
    if (r.rowCount) this.files.delete(path);
  }
}
