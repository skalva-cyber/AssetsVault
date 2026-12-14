// The quarterly-summary Edge Function (runs on Supabase on 1 Jan/Apr/Jul/Oct at 09:00 IST).
import { handle, previousQuarter, runQuarterly } from '../supabase/functions/quarterly-summary/index';

/** A tiny stand-in for the Supabase client: households, members, activity and assets tables. */
function fakeDb(tables: Record<string, any[]>) {
  const updates: any[] = [];
  const from = (t: string) => {
    let rows = [...(tables[t] ?? [])];
    const q: any = {
      select: () => q,
      eq: (col: string, v: string) => {
        rows = rows.filter((r) => (col === 'household_id' ? r.household_id === v : r[col] === v));
        return q;
      },
      gte: (_c: string, v: string) => {
        rows = rows.filter((r) => r.data.at >= v);
        return q;
      },
      lt: (_c: string, v: string) => {
        rows = rows.filter((r) => r.data.at < v);
        return q;
      },
      update: (v: any) => ({ eq: async (_c: string, id: string) => void updates.push({ id, ...v }) }),
      then: (res: any) => res({ data: rows, error: null }),
    };
    return q;
  };
  return { from, updates };
}

const H = 'hh_1';
const env = (vals: Record<string, string>) => (n: string) => vals[n];
const member = (id: string, extra: any) => ({ household_id: H, data: { id, ...extra } });
const act = (at: string, action: string, title: string, value?: number) => ({ household_id: H, data: { at, action, entityType: 'asset', entityTitle: title, memberIds: ['m1'], actorId: 'm1', value } });

function family(activity: any[]) {
  return fakeDb({
    households: [{ id: H, name: 'Kalva family', data: { createdAt: '2026-01-01T00:00:00Z', settings: { netWorthSnapshots: [] } } }],
    members: [member('m1', { name: 'Srinivas', role: 'admin', email: 'Dad@Example.com' }), member('m2', { name: 'Child', role: 'minor', guardianIds: ['m1'] }), member('m3', { name: 'Gone', email: 'gone@example.com', deletedAt: '2026-11-01' })],
    activity,
    assets: [
      { household_id: H, data: { categoryId: 'land', currentValue: 1000000, currency: 'INR' } },
      { household_id: H, data: { categoryId: 'liability', currentValue: 250000, currency: 'INR' } },
    ],
  });
}

describe('Quarterly summary Edge Function', () => {
  const JAN1 = new Date('2027-01-01T03:30:00Z'); // 09:00 IST

  test('on 1 Jan it reports Oct–Dec, through Brevo, to every current member (guardians for minors), and records the run', async () => {
    expect(previousQuarter(JAN1).key).toBe('2026-Q4');
    const db = family([act('2026-11-02T10:00:00Z', 'add', 'Plot in Guntur', 500000), act('2026-12-20T10:00:00Z', 'delete', 'Old car'), act('2026-09-30T10:00:00Z', 'add', 'Last quarter')]);
    const sent: any[] = [];
    const f = jest.fn(async (url: string, init: any) => (sent.push({ url, body: JSON.parse(init.body), headers: init.headers }), new Response('{}', { status: 201 })));
    const r = await runQuarterly(db, env({ BREVO_API_KEY: 'k', BREVO_FROM: 'from@example.org' }), f as any, JAN1);
    expect(r.results).toEqual([{ household: H, status: 201 }]);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toContain('api.brevo.com');
    expect(sent[0].body.to).toEqual([{ email: 'dad@example.com' }]);
    expect(sent[0].body.subject).toBe('Kalva family: quarterly summary 2026-Q4 – 1 added, 1 deleted');
    expect(sent[0].body.htmlContent).toContain('Plot in Guntur');
    expect(sent[0].body.htmlContent).not.toContain('Last quarter');
    expect(sent[0].body.htmlContent).toContain('₹7,50,000'); // land minus the debt
    expect(db.updates[0].data.settings).toMatchObject({ lastQuarterlyRun: '2026-Q4', netWorthSnapshots: [{ quarter: '2026-Q4', value: 750000 }] });
  });

  test('a quarter with no additions or deletions sends nothing but is recorded; a recorded quarter is never sent twice', async () => {
    const f = jest.fn();
    const db = family([]);
    const r = await runQuarterly(db, env({ BREVO_API_KEY: 'k', BREVO_FROM: 'from@example.org' }), f as any, JAN1);
    expect(r.results[0].status).toBe('skipped-no-changes');
    expect(f).not.toHaveBeenCalled();
    expect(db.updates).toHaveLength(1);

    const done = fakeDb({ households: [{ id: H, name: 'K', data: { settings: { lastQuarterlyRun: '2026-Q4' } } }] });
    expect((await runQuarterly(done, env({}), f as any, JAN1)).results[0].status).toBe('already-done');
  });

  test('without an email provider nothing is recorded, so the next run tries again', async () => {
    const db = family([act('2026-11-02T10:00:00Z', 'add', 'Plot')]);
    const r = await runQuarterly(db, env({}), jest.fn() as any, JAN1);
    expect(r.results[0].status).toBe('no-email-provider');
    expect(db.updates).toHaveLength(0);
  });

  test('only the cron call with the secret runs it', async () => {
    const db = family([]);
    const make = (() => db) as any;
    const req = (secret?: string) => new Request('https://x.supabase.co/functions/v1/quarterly-summary', { method: 'POST', headers: secret ? { 'x-cron-secret': secret } : {} });
    expect((await handle(req(), env({ CRON_SECRET: 's3' }), jest.fn() as any, make)).status).toBe(403);
    expect((await handle(req('wrong'), env({ CRON_SECRET: 's3' }), jest.fn() as any, make)).status).toBe(403);
    expect((await handle(req('anything'), env({}), jest.fn() as any, make)).status).toBe(403); // no secret set: refuse
    expect((await handle(req('s3'), env({ CRON_SECRET: 's3' }), jest.fn() as any, make)).status).toBe(200);
  });
});
