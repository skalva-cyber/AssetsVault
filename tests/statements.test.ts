// Statement agent: reads bank and demat statement emails and updates closing balances.
import { PDFDocument } from 'pdf-lib';
import { PdfWriter } from '../src/core/pdf';
import { demoMailSource, demoStatementMessages, textAttachment } from '../src/core/statementDemo';
import {
  agentState,
  applyProposal,
  extractPdfText,
  GmailSource,
  ignoreProposal,
  InboxMessage,
  manualMessage,
  maskNumbers,
  MailSource,
  parseMessage,
  parseStatementDate,
  runStatementAgent,
  setAutoApply,
} from '../src/core/statements';
import { utf8Encode } from '../src/core/util';
import { demoHousehold, MIN, signIn, device } from './support/harness';

const msg = (over: Partial<InboxMessage>): InboxMessage => ({ id: Math.random().toString(36), from: 'x@example.com', subject: '', date: '2026-11-02T05:00:00Z', text: '', attachments: [], ...over });
const source = (messages: InboxMessage[], label = 'Test inbox'): MailSource => ({ label, list: async () => messages });
const byTitle = (svc: any, t: string) => svc.assets.find((a: any) => a.title === t)!;

describe('Reading statements', () => {
  test('dates in the formats Indian banks use', () => {
    expect(parseStatementDate('31-10-2026')).toBe('2026-10-31');
    expect(parseStatementDate('31/10/26')).toBe('2026-10-31');
    expect(parseStatementDate('31-Oct-2026')).toBe('2026-10-31');
    expect(parseStatementDate('31 October 2026')).toBe('2026-10-31');
    expect(parseStatementDate('Oct 31, 2026')).toBe('2026-10-31');
    expect(parseStatementDate('2026-10-31')).toBe('2026-10-31');
    expect(parseStatementDate('45-13-2026')).toBeUndefined();
  });

  test('bank email body: institution, last 4 digits, closing balance and date', async () => {
    const r = await parseMessage(msg({ from: 'HDFC Bank <estatement@hdfcbank.net>', subject: 'Your account statement', text: 'Statement for account ending 5678 for 01/10/2026 to 31/10/2026. Opening balance INR 1,00,000.00. Closing balance as on 31-Oct-2026: INR 2,26,940.15' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.statement.institution.key).toBe('hdfc');
    expect(r.statement.last4).toBe('5678');
    expect(r.statement.balance).toBe(226940.15);
    expect(r.statement.asOf).toBe('2026-10-31');
  });

  test('takes the closing figure, not the opening one, and handles ₹, Rs. and lakh', async () => {
    const a = await parseMessage(msg({ from: 'a@sbi.co.in', subject: 'statement', text: 'A/c No: XXXX1234\nOpening Balance: Rs. 10,000.00\nClosing Balance: ₹12,345.50' }));
    expect(a.ok && a.statement.balance).toBe(12345.5);
    const b = await parseMessage(msg({ from: 'a@kotak.com', subject: 'statement', text: 'a/c XX4321 closing balance 2.5 lakh as on 30-09-2026' }));
    expect(b.ok && b.statement.balance).toBe(250000);
    const c = await parseMessage(msg({ from: 'a@axisbank.com', subject: 'statement', text: 'a/c XX1111 Closing Balance: Rs. 5,000.00 Dr' }));
    expect(c.ok && c.statement.balance).toBe(-5000);
  });

  test('does not mistake a date or account number for the balance', async () => {
    const r = await parseMessage(msg({ from: 'a@icicibank.com', subject: 'statement', text: 'Closing balance as on 31-10-2026 for a/c 001234567890 : Rs. 45,600.00' }));
    expect(r.ok && r.statement.balance).toBe(45600);
    expect(r.ok && r.statement.last4).toBe('7890');
  });

  test('demat holdings statement in a PDF attachment (text extracted from the PDF)', async () => {
    const w = await PdfWriter.create('Holdings');
    w.text('Client ID: AB1234 DP ID: 12081600');
    w.text('Total portfolio value as on 31-10-2026: Rs. 19,42,300.00');
    const bytes = await w.save();
    const t = await extractPdfText(bytes);
    expect(t.encrypted).toBe(false);
    expect(t.text).toContain('Total portfolio value');
    const r = await parseMessage(msg({ from: 'Zerodha <no-reply@reports.zerodha.net>', subject: 'Holdings statement', text: 'attached', attachments: [{ filename: 'h.pdf', mimeType: 'application/pdf', bytes }] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.statement.kind).toBe('demat');
    expect(r.statement.clientId).toBe('AB1234');
    expect(r.statement.balance).toBe(1942300);
    expect(r.statement.fromAttachment).toBe('h.pdf');
  });

  test('password-protected PDF is reported, not guessed', async () => {
    const [locked] = (await demoStatementMessages(new Date('2026-11-28T00:00:00Z'))).filter((m) => m.id === 'demo-icici');
    expect((await extractPdfText(locked.attachments[0].bytes)).encrypted).toBe(true);
    const r = await parseMessage(locked);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe('password-protected');
    expect(r.institution?.key).toBe('icici');
  });

  test('promotions, OTPs and unknown senders are ignored', async () => {
    expect((await parseMessage(msg({ from: 'offers@shop.example', subject: 'Sale', text: 'Rs. 500 off' }))).ok).toBe(false);
    expect((await parseMessage(msg({ from: 'alerts@hdfcbank.net', subject: 'OTP', text: 'Your OTP is 123456' }))).ok).toBe(false);
    const r = await parseMessage(msg({ from: 'x@unknownbank.example', subject: 'statement', text: 'Closing balance Rs. 1,000.00' }));
    expect(!r.ok && r.reason).toBe('unknown-institution');
  });

  test('account numbers in subject lines are cut to the last 4 digits', () => {
    expect(maskNumbers('E-account statement for A/c XXXXXXX1234 for Oct 2026')).toBe('E-account statement for A/c …1234 for Oct 2026');
    expect(maskNumbers('Statement 001234567890')).toBe('Statement …7890');
    expect(maskNumbers('Statement for Oct 2026')).toBe('Statement for Oct 2026');
  });

  test('statement date found even without an "as on" label', async () => {
    const r = await parseMessage(msg({ from: 'a@kotak.com', subject: 'e-statement', text: 'statement of your account XX4321 for 31-Oct-2026. Closing Balance: Rs. 15,780.00' }));
    expect(r.ok && r.statement.asOf).toBe('2026-10-31');
  });

  test('a forwarded statement is recognised by the bank name in the text', async () => {
    const r = await parseMessage(msg({ from: 'ravi@gmail.com', subject: 'Fwd: statement', text: 'From: State Bank of India\nAccount Number: XXXXXXX1234\nClosing Balance: Rs. 4,00,000.00' }));
    expect(r.ok && r.statement.institution.key).toBe('sbi');
  });
});

describe('The agent on the demo family', () => {
  test('demo inbox: high-confidence matches update balances, the rest wait for review', async () => {
    const { svc, cloud } = await demoHousehold();
    const before = svc.consolidated().total;
    const res = await runStatementAgent(svc, demoMailSource(cloud.clock.now));
    const p = (title: string) => res.proposals.find((x) => x.assetTitle === title);
    // Read 8 emails; the promotion is skipped without keeping anything.
    expect(res.read).toBe(8);
    expect(res.proposals).toHaveLength(7);
    expect(p('SBI Savings – Tenali')?.status).toBe('applied');
    expect(p('HDFC Savings – Kondapur')?.status).toBe('applied');
    expect(p('Zerodha demat')?.status).toBe('applied');
    expect(byTitle(svc, 'SBI Savings – Tenali').currentValue).toBe(438512.4);
    expect(byTitle(svc, 'HDFC Savings – Kondapur').currentValue).toBe(226940.15);
    expect(byTitle(svc, 'Zerodha demat').currentValue).toBe(1942300);
    // Only Groww account, but no client ID in the email: medium confidence, needs a person.
    expect(p('Groww demat')).toMatchObject({ status: 'review', confidence: 'medium', balance: 658250.75 });
    expect(byTitle(svc, 'Groww demat').currentValue).toBe(640000);
    // The older SBI statement never overwrites the newer one.
    expect(res.proposals.filter((x) => x.institution === 'State Bank of India').map((x) => x.status).sort()).toEqual(['applied', 'older']);
    // Password-protected ICICI PDF: matched to the only ICICI account, balance to be entered.
    expect(p('Arjun – ICICI Savings')?.status).toBe('unreadable');
    // Kotak: no Kotak account in the vault.
    expect(res.proposals.find((x) => x.institution === 'Kotak Mahindra Bank')?.status).toBe('unmatched');
    expect(res.applied).toBe(3);
    expect(svc.consolidated().total).toBeCloseTo(before + (438512.4 - 425000) + (226940.15 - 210000) + (1942300 - 1850000), 2);
  });

  test('every applied update emails all family members, through the normal alerts', async () => {
    const { svc, cloud } = await demoHousehold();
    await svc.tick();
    cloud.clock.advance(15 * MIN);
    await svc.tick();
    const n = cloud.mail.messages.length;
    await runStatementAgent(svc, demoMailSource(cloud.clock.now));
    cloud.clock.advance(MIN);
    await svc.tick();
    const fresh = cloud.mail.messages.slice(n);
    expect(fresh.length).toBeGreaterThan(0);
    const body = fresh.map((m) => m.text).join('\n');
    expect(body).toContain('SBI Savings');
    expect(body).toContain('Zerodha demat');
    expect(new Set(fresh.flatMap((m) => m.to))).toEqual(new Set(svc.recipients('update')));
  });

  test('running again reads nothing twice and changes nothing', async () => {
    const { svc, cloud } = await demoHousehold();
    const src = demoMailSource(cloud.clock.now);
    await runStatementAgent(svc, src);
    const total = svc.consolidated().total;
    const again = await runStatementAgent(svc, src);
    expect(again.read).toBe(0);
    expect(again.proposals).toHaveLength(0);
    expect(svc.consolidated().total).toBe(total);
  });

  test('review items: apply, pick an account, enter a balance, or ignore', async () => {
    const { svc, cloud } = await demoHousehold();
    await setAutoApply(svc, false);
    const res = await runStatementAgent(svc, demoMailSource(cloud.clock.now));
    expect(res.applied).toBe(0);
    const groww = res.proposals.find((x) => x.assetTitle === 'Groww demat')!;
    await applyProposal(svc, groww.id);
    expect(byTitle(svc, 'Groww demat').currentValue).toBe(658250.75);
    // Kotak statement belongs to an account the person picks.
    const kotak = res.proposals.find((x) => x.institution === 'Kotak Mahindra Bank')!;
    await expect(applyProposal(svc, kotak.id)).rejects.toThrow(/Pick the account/);
    const sukanya = byTitle(svc, 'Sukanya Samriddhi – Meera');
    await applyProposal(svc, kotak.id, sukanya.id);
    expect(byTitle(svc, 'Sukanya Samriddhi – Meera').currentValue).toBe(15780);
    // Locked PDF: the person types the closing balance.
    const icici = res.proposals.find((x) => x.status === 'unreadable')!;
    await expect(applyProposal(svc, icici.id)).rejects.toThrow(/Enter the closing balance/);
    await applyProposal(svc, icici.id, undefined, 51234.5);
    expect(byTitle(svc, 'Arjun – ICICI Savings').currentValue).toBe(51234.5);
    const hdfc = res.proposals.find((x) => x.assetTitle === 'HDFC Savings – Kondapur')!;
    await ignoreProposal(svc, hdfc.id);
    expect(byTitle(svc, 'HDFC Savings – Kondapur').currentValue).toBe(210000);
    const st = agentState(svc);
    expect(st.proposals.find((x) => x.id === hdfc.id)?.status).toBe('ignored');
    expect(st.proposals.find((x) => x.id === groww.id)).toMatchObject({ status: 'applied', oldValue: 640000 });
  });

  test('an older statement arriving later does not overwrite a newer balance', async () => {
    const { svc } = await demoHousehold();
    const newer = msg({ id: 'n', from: 'a@hdfcbank.net', subject: 'statement', text: 'account ending 5678 Closing balance as on 31-10-2026: Rs. 2,50,000.00' });
    const older = msg({ id: 'o', from: 'a@hdfcbank.net', subject: 'statement', text: 'account ending 5678 Closing balance as on 30-09-2026: Rs. 2,00,000.00' });
    await runStatementAgent(svc, source([newer]));
    const r = await runStatementAgent(svc, source([older]));
    expect(r.proposals[0].status).toBe('older');
    expect(byTitle(svc, 'HDFC Savings – Kondapur').currentValue).toBe(250000);
  });

  test('a balance that is already right is marked up to date', async () => {
    const { svc } = await demoHousehold();
    const r = await runStatementAgent(svc, source([msg({ from: 'a@hdfcbank.net', subject: 'statement', text: 'account ending 5678 Closing balance: Rs. 2,10,000.00' })]));
    expect(r.proposals[0].status).toBe('unchanged');
  });

  test('a wrong account number never auto-applies to a different account', async () => {
    const { svc } = await demoHousehold();
    const r = await runStatementAgent(svc, source([msg({ from: 'a@hdfcbank.net', subject: 'statement', text: 'account ending 9999 Closing balance: Rs. 9,99,999.00' })]));
    expect(r.proposals[0].status).toBe('unmatched');
    expect(byTitle(svc, 'HDFC Savings – Kondapur').currentValue).toBe(210000);
  });

  test('pasted or uploaded statements go through the same checks', async () => {
    const { svc, cloud } = await demoHousehold();
    const m = manualMessage({ file: textAttachment('stmt.txt', 'Groww\nClient ID: GW99887\nHoldings value: ₹7,00,000.00 as on 31-10-2026') }, cloud.clock.now());
    const r = await runStatementAgent(svc, source([m], 'Uploaded by you'));
    expect(r.proposals[0]).toMatchObject({ status: 'applied', confidence: 'high', assetTitle: 'Groww demat' });
    expect(byTitle(svc, 'Groww demat').currentValue).toBe(700000);
  });

  test('only admins can run the agent', async () => {
    const { svc, cloud } = await demoHousehold();
    const arjun = device(cloud);
    await signIn(cloud, arjun, 'arjun@example.com');
    await arjun.openHousehold(svc.household!.id, { passphrase: 'family-secret-123' });
    await expect(runStatementAgent(arjun, demoMailSource(cloud.clock.now))).rejects.toThrow(/admin/);
  });

  test('nothing from the emails is stored except the extracted figures', async () => {
    const { svc, cloud } = await demoHousehold();
    await runStatementAgent(svc, demoMailSource(cloud.clock.now));
    const saved = JSON.stringify(svc.household!.settings.statementAgent);
    expect(saved).not.toContain('please find attached');
    expect(saved).not.toContain('demo-sbi'); // message ids are kept only as hashes
    expect(saved).not.toContain('XXXXXXX1234');
  });
});

describe('Gmail (read-only)', () => {
  const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  test('lists matching emails, decodes bodies and PDF attachments, never writes', async () => {
    const w = await PdfWriter.create('stmt');
    w.text('Client ID: AB1234');
    w.text('Total portfolio value: Rs. 20,00,000.00');
    const pdf = await w.save();
    const calls: { url: string; auth?: string }[] = [];
    const fetchImpl = async (url: string, init?: { headers?: Record<string, string> }) => {
      calls.push({ url, auth: init?.headers?.Authorization });
      const ok = (body: any) => ({ ok: true, status: 200, json: async () => body });
      if (url.includes('/messages?q=')) return ok({ messages: [{ id: 'm1' }, { id: 'm2' }] });
      if (url.endsWith('/messages/m1?format=full'))
        return ok({ id: 'm1', internalDate: String(Date.parse('2026-11-02T05:00:00Z')), payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'Zerodha <no-reply@reports.zerodha.net>' }, { name: 'Subject', value: 'Holdings statement' }], parts: [{ mimeType: 'text/plain', body: { data: b64url(utf8Encode('Your statement is attached')) } }, { mimeType: 'application/pdf', filename: 'h.pdf', body: { attachmentId: 'att1' } }] } });
      if (url.endsWith('/messages/m1/attachments/att1')) return ok({ data: b64url(pdf) });
      if (url.endsWith('/messages/m2?format=full'))
        return ok({ id: 'm2', internalDate: String(Date.parse('2026-11-03T05:00:00Z')), payload: { mimeType: 'text/html', headers: [{ name: 'From', value: 'HDFC Bank <estatement@hdfcbank.net>' }, { name: 'Subject', value: 'Account statement' }], body: { data: b64url(utf8Encode('<p>Account ending <b>5678</b></p><table><tr><td>Closing balance</td><td>&#8377; 2,30,000.00</td></tr></table>')) } } });
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const g = new GmailSource('token-123', 'Gmail (test)', fetchImpl);
    const list = await g.list();
    expect(list).toHaveLength(2);
    expect(calls.every((c) => c.auth === 'Bearer token-123')).toBe(true);
    expect(calls.every((c) => c.url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages'))).toBe(true);
    expect(decodeURIComponent(calls[0].url)).toContain('from:(sbi.co.in');
    const { svc } = await demoHousehold();
    const r = await runStatementAgent(svc, g);
    expect(r.applied).toBe(2);
    expect(byTitle(svc, 'Zerodha demat').currentValue).toBe(2000000);
    expect(byTitle(svc, 'HDFC Savings – Kondapur').currentValue).toBe(230000);
    expect(agentState(svc).lastSource).toBe('Gmail (test)');
  });

  test('an expired Gmail sign-in gives a clear message', async () => {
    const g = new GmailSource('old', 'Gmail', async () => ({ ok: false, status: 401, json: async () => ({}) }));
    await expect(g.list()).rejects.toThrow(/Connect Gmail again/);
  });
});

test('statement PDFs made by the demo are real PDFs', async () => {
  for (const m of await demoStatementMessages(new Date('2026-11-28T00:00:00Z')))
    for (const a of m.attachments) await expect(PDFDocument.load(a.bytes, { ignoreEncryption: true })).resolves.toBeTruthy();
});
