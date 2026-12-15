// US banks and brokers: the statement agent reads sample statements in the layouts these institutions commonly
// use (summary lines in the email or a PDF). These are sample texts written for the tests, not real statements;
// support for each institution is claimed only as far as these cases go.
import { PdfWriter } from '../src/core/pdf';
import { INSTITUTIONS, InboxMessage, parseMessage, parseStatementDate, runStatementAgent } from '../src/core/statements';
import { seedMillerDemo } from '../src/core/seed';
import { device, makeCloud, signIn } from './support/harness';

const msg = (from: string, subject: string, text: string, attachments: InboxMessage['attachments'] = []): InboxMessage => ({ id: Math.random().toString(36), from, subject, date: '2026-12-03T14:00:00Z', text, attachments });
async function pdf(lines: string[]) {
  const w = await PdfWriter.create('statement');
  for (const l of lines) w.text(l);
  return { filename: 'statement.pdf', mimeType: 'application/pdf', bytes: await w.save() };
}

type Case = [string, () => Promise<InboxMessage>, number, { last4?: string; clientId?: string; asOf: string; inst: string }];
const cases: Case[] = [
  ['Chase checking summary (PDF)', async () => msg('Chase <no.reply.alerts@chase.com>', 'Your Chase statement is ready', 'Your statement is attached.', [await pdf(['JPMorgan Chase Bank, N.A.', 'November 01, 2026 through November 30, 2026', 'Account Number: 000000123454092', 'CHECKING SUMMARY', 'Beginning Balance $10,215.30', 'Deposits and Additions 6,400.00', 'Electronic Withdrawals -3,705.23', 'Ending Balance $12,910.07'])]), 12910.07, { last4: '4092', asOf: '2026-11-30', inst: 'chase' }],
  ['Bank of America ending balance on date', async () => msg('Bank of America <onlinebanking@ealerts.bankofamerica.com>', 'Your statement is available', 'Your Advantage Savings statement\nAccount ending in 3311\nBeginning balance on November 1, 2026 $20,000.00\nEnding balance on November 30, 2026 $20,412.55'), 20412.55, { last4: '3311', asOf: '2026-11-30', inst: 'bofa' }],
  ['Wells Fargo month-first dates', async () => msg('Wells Fargo Online <alerts@notify.wellsfargo.com>', 'Your Wells Fargo statement', 'Statement period 11/01/2026 - 11/30/2026\nEveryday Checking  Account number: 1234567890\nBeginning balance on 11/1 $3,100.00\nEnding balance on 11/30 $2,876.40'), 2876.4, { last4: '7890', asOf: '2026-11-30', inst: 'wellsfargo' }],
  ['Citibank closing balance', async () => msg('Citi Alerts <alerts@info6.citi.com>', 'Your Citibank statement', 'Citi Priority Account ending in 5521\nStatement period: Nov 1 - Nov 30, 2026\nClosing balance as of 11/30/2026: $48,110.00'), 48110, { last4: '5521', asOf: '2026-11-30', inst: 'citi' }],
  ['Capital One 360 savings', async () => msg('Capital One <capitalone@notification.capitalone.com>', 'Your 360 Performance Savings eStatement', '360 Performance Savings...7781\nStatement Period: Nov 1, 2026 - Nov 30, 2026\nEnding Balance $35,142.18'), 35142.18, { last4: '7781', asOf: '2026-11-30', inst: 'capitalone' }],
  ['Fidelity 401(k) ending account value (PDF)', async () => msg('Fidelity Investments <Fidelity.Alerts@alert.fidelity.com>', 'Your quarterly statement is ready', 'View your statement.', [await pdf(['Fidelity Investments', 'Account Number Z12-345678', 'Statement Period: October 1, 2026 - November 30, 2026', 'Beginning Account Value $208,960.11', 'Ending Account Value $216,402.87'])]), 216402.87, { clientId: 'Z12345678', asOf: '2026-11-30', inst: 'fidelity' }],
  ['Vanguard total account value', async () => msg('Vanguard <vanguard@eonline.e-vanguard.com>', 'Your Vanguard statement', 'Roth IRA brokerage account 8765-4321\nTotal account value as of 11/30/2026: $69,015.40'), 69015.4, { clientId: '87654321', asOf: '2026-11-30', inst: 'vanguard' }],
  ['Schwab ending value', async () => msg('Charles Schwab <donotreply@mail.schwab.com>', 'Your Schwab statement is ready', 'Schwab One account 2468-1357\nStatement period November 1-30, 2026\nStarting Value $40,880.00\nEnding Value $41,977.25'), 41977.25, { clientId: '24681357', asOf: '2026-11-30', inst: 'schwab' }],
];

describe('US statements', () => {
  test.each(cases)('%s', async (_n, make, balance, want) => {
    const r = await parseMessage(await make());
    if (!r.ok) throw new Error(`not read: ${r.reason}`);
    expect(r.statement.institution.key).toBe(want.inst);
    expect(r.statement.balance).toBe(balance);
    expect(r.statement.asOf).toBe(want.asOf);
    if (want.last4) expect(r.statement.last4).toBe(want.last4);
    if (want.clientId) expect(r.statement.clientId).toBe(want.clientId);
  });

  test('every US institution in the list has a sample statement test', () => {
    const us = INSTITUTIONS.filter((i) => i.country === 'US').map((i) => i.key).sort();
    expect(us).toEqual([...new Set(cases.map((c) => c[3].inst))].sort());
  });

  test('US dates are month first; Indian dates stay day first', () => {
    expect(parseStatementDate('11/30/2026', 'MDY')).toBe('2026-11-30');
    expect(parseStatementDate('03/04/2026', 'MDY')).toBe('2026-03-04');
    expect(parseStatementDate('03/04/2026')).toBe('2026-04-03');
  });

  test('a "statement is ready" notice with no figures is not applied', async () => {
    const r = await parseMessage(msg('Chase <no.reply.alerts@chase.com>', 'Your statement is ready', 'Your account statement for the account ending in 4092 is available. Sign in to chase.com to view it.'));
    expect(r.ok).toBe(false);
  });

  test('card and transfer alerts are not statements', async () => {
    const r = await parseMessage(msg('Chase <no.reply.alerts@chase.com>', 'You sent $250.00 with Zelle', 'You sent $250.00 to John. Account ending in 4092. Available balance $12,230.07'));
    expect(r.ok).toBe(false);
  });

  test('Miller family: statements update the right accounts', async () => {
    const cloud = makeCloud();
    const svc = device(cloud);
    await signIn(cloud, svc, 'mike@example.com');
    await svc.createHousehold({ name: 'Miller family', region: 'US', admin: { name: 'Mike Miller', relation: 'Husband', role: 'admin', email: 'mike@example.com' } });
    await seedMillerDemo(svc);
    const msgs = await Promise.all([cases[0][1](), cases[5][1](), cases[6][1](), cases[7][1](), cases[4][1]()]);
    const res = await runStatementAgent(svc, { label: 'test', list: async () => msgs });
    const v = (t: string) => svc.assets.find((a) => a.title === t)!.currentValue;
    const st = (t: string) => res.proposals.find((p) => p.assetTitle === t)?.status;
    expect(st('Chase Total Checking')).toBe('applied');
    expect(v('Chase Total Checking')).toBe(12910.07);
    expect(st('401(k) – Fidelity')).toBe('applied');
    expect(v('401(k) – Fidelity')).toBe(216402.87);
    expect(st('Roth IRA – Vanguard')).toBe('applied');
    expect(st('529 college savings – Emma & Jake')).toBe('applied');
    expect(st('High-yield savings (Capital One 360)')).toBe('applied');
    // Updates go out as normal family change emails.
    await svc.flushAll();
    expect(cloud.mail.messages.some((m) => /401\(k\)/.test(m.text))).toBe(true);
  });
});
