// The GitHub keep-alive job calls public.keepalive_ping() with the anonymous key twice a day.
// Checks the real migration: anon may call the function (a real write), but can't touch the
// heartbeat table or any family table directly.
import { Client } from 'pg';
import { pgAvailable, PgServer, startPg } from './support/pgCloud';

const d = pgAvailable() ? describe : describe.skip;

d('keep-alive heartbeat (supabase/migrations/20261214000000_keepalive.sql)', () => {
  let pg: PgServer;
  let c: Client;
  beforeAll(async () => {
    pg = await startPg();
    const { host, port } = JSON.parse(pg.url);
    c = new Client({ host, port, user: 'postgres', database: 'postgres' });
    await c.connect();
  });
  afterAll(async () => {
    await c?.end();
    pg?.stop();
  });

  const asAnon = async <T>(sql: string) => {
    await c.query('begin; set local role anon');
    try {
      const r = await c.query(sql);
      await c.query('commit');
      return r.rows as T[];
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  };

  it('anon can ping, and each ping is a real write', async () => {
    const [a] = await asAnon<{ keepalive_ping: Date }>('select public.keepalive_ping()');
    const [b] = await asAnon<{ keepalive_ping: Date }>('select public.keepalive_ping()');
    expect(a.keepalive_ping).toBeInstanceOf(Date);
    expect(b.keepalive_ping.getTime()).toBeGreaterThanOrEqual(a.keepalive_ping.getTime());
    const r = await c.query('select id, pings from public.keepalive');
    expect(r.rows).toEqual([{ id: 1, pings: '2' }]);
  });

  it('anon cannot read or change the heartbeat table or family data directly', async () => {
    await expect(asAnon('select * from public.keepalive')).rejects.toThrow(/permission denied/);
    await expect(asAnon('update public.keepalive set pings = 0')).rejects.toThrow(/permission denied/);
    await expect(asAnon('select id from public.households')).rejects.toThrow(/permission denied/);
  });
});
