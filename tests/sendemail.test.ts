import { POST } from '../api/send-email';

describe('cloud family email function', () => {
  const env = { ...process.env };
  let calls: { url: string; body?: any }[] = [];
  beforeEach(() => {
    calls = [];
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    process.env.BREVO_API_KEY = 'k';
    process.env.BREVO_FROM = 'from@example.org';
    (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
      if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1' }), { status: init.headers.authorization === 'Bearer good' ? 200 : 401 });
      if (url.includes('/rest/v1/household_access')) return new Response(JSON.stringify([{ email: 'wife@family.com' }, { email: 'me@family.com' }]));
      return new Response('{}', { status: 201 });
    });
  });
  afterAll(() => {
    process.env = env;
  });
  const req = (auth: string, body: any) => new Request('https://assetsvault.vercel.app/api/send-email', { method: 'POST', headers: { authorization: auth, origin: 'https://assetsvault.vercel.app' }, body: JSON.stringify(body) });

  test('only sends to members of the caller’s own households', async () => {
    const r = await POST(req('Bearer good', { to: ['Wife@family.com', 'stranger@evil.com'], subject: 'Asset added', text: 'hi' }));
    expect(r.status).toBe(200);
    const brevo = calls.find((c) => c.url.includes('brevo'))!;
    expect(brevo.body.to).toEqual([{ email: 'wife@family.com' }]);
  });
  test('refuses when nobody permitted is addressed', async () => {
    expect((await POST(req('Bearer good', { to: ['stranger@evil.com'], subject: 's', text: 't' }))).status).toBe(400);
  });
  test('refuses without a valid sign-in', async () => {
    expect((await POST(req('Bearer bad', { to: ['wife@family.com'], subject: 's', text: 't' }))).status).toBe(401);
    expect(calls.some((c) => c.url.includes('brevo'))).toBe(false);
  });
});

test('the browser transport calls fetch unbound (no "Illegal invocation")', async () => {
  const { EdgeFunctionTransport } = await import('../src/core/email');
  const real = globalThis.fetch;
  (globalThis as any).fetch = function (this: unknown) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    return Promise.resolve(new Response('{"sent":true}'));
  };
  try {
    const t = new EdgeFunctionTransport('https://site/api', async () => 'tok');
    await expect(t.send({ to: ['a@b.com'], subject: 's', text: 't' } as any)).resolves.toEqual({ sent: true });
  } finally {
    (globalThis as any).fetch = real;
  }
});
