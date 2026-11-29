// AI help: whatever an AI proposes is checked against the app's own data, and an AI-read balance is never applied by itself.
import { aiToStatement, categoriesForAi, mergeAiAsset, pickDeviceCategory, type AiAsset } from '../src/core/aiFill';
import { parseQuickAdd } from '../src/core/smartfill';
import { InboxMessage, MailSource, runStatementAgent, setAutoApply } from '../src/core/statements';
import { demoHousehold } from './support/harness';

const blank: AiAsset = { categoryId: null, title: null, owner: null, currentValue: null, fields: [], docType: null, docNumber: null, issueDate: null, expiryDate: null };

describe('AI answers are checked before they reach a form', () => {
  test('a valid AI reading fills the form and says who read it', async () => {
    const { svc } = await demoHousehold();
    const rules = parseQuickAdd('my grandmother left me something', svc.categories, svc.activeMembers);
    const owner = svc.activeMembers[1].name;
    const f = mergeAiAsset(rules, { ...blank, categoryId: 'jewelry', title: 'Gold bangles', owner, currentValue: 300000, fields: [{ key: 'metal', value: 'gold' }, { key: 'weight', value: '40' }] }, svc.categories, svc.activeMembers, 'device');
    expect(f.categoryId).toBe('jewelry');
    expect(f.ownerId).toBe(svc.activeMembers[1].id);
    expect(f.currentValue).toBe(300000);
    expect(f.fields.metal).toBe('Gold'); // matched to the dropdown's own spelling
    expect(f.fields.weight).toBe(40);
    expect(f.readBy).toBe('device');
  });

  test('made-up categories, people, options, dates and values are dropped', async () => {
    const { svc } = await demoHousehold();
    const rules = parseQuickAdd('SBI savings account ending 4321 with 2.5 lakh', svc.categories, svc.activeMembers);
    const f = mergeAiAsset(rules, { ...blank, categoryId: 'spaceship', owner: 'Somebody Else', currentValue: -5, fields: [{ key: 'accountType', value: 'Moon account' }, { key: 'notAField', value: 'x' }], expiryDate: '31/12/2030', docType: 'Ransom note' }, svc.categories, svc.activeMembers, 'claude');
    expect(f.categoryId).toBe(rules.categoryId);
    expect(f.ownerId).toBe(rules.ownerId);
    expect(f.currentValue).toBe(rules.currentValue);
    expect(f.fields.notAField).toBeUndefined();
    expect(f.fields.accountType).not.toBe('Moon account');
    expect(f.expiryDate).toBeUndefined();
    expect(f.docType).toBe(rules.docType);
  });

  test('the on-device model only picks a kind when it is clearly ahead', () => {
    expect(pickDeviceCategory([{ id: 'land', score: 0.7 }, { id: 'house', score: 0.2 }])).toBe('land');
    expect(pickDeviceCategory([{ id: 'land', score: 0.45 }, { id: 'house', score: 0.4 }])).toBeUndefined();
    expect(pickDeviceCategory([{ id: 'land', score: 0.2 }])).toBeUndefined();
    expect(pickDeviceCategory([])).toBeUndefined();
  });

  test('the AI is told the categories, their fields and dropdown options', async () => {
    const { svc } = await demoHousehold();
    const cats = categoriesForAi(svc.categories);
    const j = cats.find((c) => c.id === 'jewelry')!;
    expect(j.fields.find((f) => f.key === 'metal')?.options).toContain('Gold');
  });
});

describe('AI reading of statement emails', () => {
  const ok = { isStatement: true, institution: 'HDFC Bank', kind: 'bank' as const, last4: '5678', clientId: null, closingBalance: 250000, asOf: '2026-10-31' };

  test('a sound reading becomes a statement; doubtful ones are refused', () => {
    expect(aiToStatement(ok, '2026-11-02T05:00:00Z')).toMatchObject({ balance: 250000, last4: '5678', asOf: '2026-10-31', label: 'Read by AI' });
    expect(aiToStatement({ ...ok, isStatement: false }, '2026-11-02T05:00:00Z')).toBeUndefined();
    expect(aiToStatement({ ...ok, institution: 'Bank of Nowhere' }, '2026-11-02T05:00:00Z')).toBeUndefined();
    expect(aiToStatement({ ...ok, closingBalance: null }, '2026-11-02T05:00:00Z')).toBeUndefined();
    expect(aiToStatement({ ...ok, asOf: '2027-01-01' }, '2026-11-02T05:00:00Z')).toBeUndefined();
    expect(aiToStatement({ ...ok, last4: '56' }, '2026-11-02T05:00:00Z')?.last4).toBeUndefined();
  });

  test('an AI-read balance always waits for the person, even with auto-update on', async () => {
    const { svc } = await demoHousehold();
    await setAutoApply(svc, true);
    const msg: InboxMessage = { id: 'ai-1', from: 'HDFC Bank <estatement@hdfcbank.net>', subject: 'Your account statement for October', date: '2026-11-02T05:00:00Z', text: 'Dear customer, your account ending 5678 now holds two lakh fifty thousand rupees as at the end of October.', attachments: [] };
    const source: MailSource = { label: 'Test inbox', list: async () => [msg] };
    const before = svc.assets.find((a) => a.title === 'HDFC Savings – Kondapur')!.currentValue;
    const r = await runStatementAgent(svc, source, { ai: async () => aiToStatement(ok, msg.date) });
    expect(r.applied).toBe(0);
    expect(r.proposals[0]).toMatchObject({ status: 'review', balance: 250000, confidence: 'medium' });
    expect(r.proposals[0].note).toMatch(/^Read by AI/);
    expect(svc.assets.find((a) => a.title === 'HDFC Savings – Kondapur')!.currentValue).toBe(before);
  });

  test('if the AI fails, the agent carries on with the rules', async () => {
    const { svc } = await demoHousehold();
    const msg: InboxMessage = { id: 'ai-2', from: 'HDFC Bank <estatement@hdfcbank.net>', subject: 'Statement', date: '2026-11-02T05:00:00Z', text: 'Your statement is attached.', attachments: [] };
    const r = await runStatementAgent(svc, { label: 'x', list: async () => [msg] }, { ai: async () => { throw new Error('offline'); } });
    expect(r.applied).toBe(0);
  });
});

describe('On-device model', () => {
  test('every built-in kind of asset has a plain description to compare with; custom ones use their fields', async () => {
    const { categoryHint } = await import('../src/core/aiFill');
    const { svc } = await demoHousehold();
    for (const c of svc.categories) expect(categoryHint(c).length).toBeGreaterThan(10);
    expect(categoryHint({ id: 'x1', label: 'Art', fields: [{ key: 'artist', label: 'Artist', type: 'text' }], docTypes: [] } as any)).toBe('Art: Artist');
  });
  test('similarity of normalised vectors', async () => {
    const { similarity } = await import('../src/core/aiFill');
    expect(similarity([1, 0], [1, 0])).toBe(1);
    expect(similarity([1, 0], [0, 1])).toBe(0);
  });
});
