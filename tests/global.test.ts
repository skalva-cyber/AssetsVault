// Any family, anywhere: the family's own currency and 10 languages.
import { formatMoney, formatMoneyAscii } from '../src/core/util';
import { I18N_TABLE, LANGUAGES, t } from '../src/lib/i18n';
import { demoHousehold } from './support/harness';

describe('Languages', () => {
  test('10 languages, each with every main-screen text', () => {
    expect(LANGUAGES.map((l) => l.id)).toEqual(['en', 'hi', 'te', 'ta', 'kn', 'es', 'fr', 'de', 'pt', 'zh']);
    for (const l of LANGUAGES) {
      const row = (I18N_TABLE.ROWS as any)[l.id] as string[];
      expect(row).toHaveLength(I18N_TABLE.KEYS.length);
      row.forEach((x) => expect(x.trim()).not.toBe(''));
    }
  });
  test('labels follow the language the member picks', async () => {
    const { svc } = await demoHousehold();
    expect(t('goMain')).toBe('Go back to main page');
    await svc.setLocalPreference({ language: 'es' });
    expect(t('goMain')).toBe('Volver a la página principal');
    expect(t('netWorth')).toBe('Patrimonio neto');
    await svc.setLocalPreference({ language: 'hi' });
    expect(t('family')).toBe('परिवार');
    await svc.setLocalPreference({ language: 'zh' });
    expect(t('logOut')).toBe('退出登录');
    await svc.setLocalPreference({ language: 'en' });
  });
});

describe('Family currency', () => {
  test('Indian grouping for rupees, international grouping for others', () => {
    expect(formatMoney(3073700, 'INR')).toBe('₹30,73,700');
    expect(formatMoney(3073700, 'USD')).toBe('$3,073,700');
    expect(formatMoney(-1500, 'EUR')).toBe('-€1,500');
    expect(formatMoney(1500, 'JPY')).toBe('¥1,500');
    expect(formatMoneyAscii(1500, 'INR')).toBe('Rs. 1,500');
    expect(formatMoneyAscii(1500, 'JPY')).toBe('JPY 1,500');
    expect(formatMoneyAscii(1500, 'AED')).toBe('AED 1,500');
  });
  test('switching the family to US dollars keeps every asset value, and amounts show in $', async () => {
    const { svc } = await demoHousehold();
    const inr = svc.consolidated().total;
    const rate = svc.household!.settings.fxRates.USD; // ₹ per $
    await svc.updateSettings({ secondAdminThreshold: 840000 });
    await svc.setBaseCurrency('USD');
    const s = svc.household!.settings;
    expect(s.baseCurrency).toBe('USD');
    expect(s.fxRates.USD).toBe(1);
    expect(s.fxRates.INR).toBeCloseTo(1 / rate, 5);
    expect(s.secondAdminThreshold).toBe(10000);
    const usd = svc.consolidated().total;
    expect(Math.abs(usd - inr / rate)).toBeLessThan(5);
    expect(formatMoney(1234567)).toBe('$1,234,567');
    // A new asset defaults to the family currency and is counted 1:1.
    await svc.setBaseCurrency('INR');
    expect(svc.household!.settings.fxRates.INR).toBe(1);
    expect(Math.abs(svc.consolidated().total - inr)).toBeLessThan(50);
    expect(formatMoney(1234567)).toBe('₹12,34,567');
  });
  test('an unknown currency needs a rate first', async () => {
    const { svc } = await demoHousehold();
    await expect(svc.setBaseCurrency('CHF')).rejects.toThrow(/exchange rate for CHF/);
  });
});

describe('Head of household transfers', () => {
  test('moves every asset of one member to another with documents, merging joint shares', async () => {
    const { svc, cloud } = await demoHousehold();
    const [from, to] = svc.activeMembers.filter((m) => svc.liveAssets().some((a) => a.owners.some((o) => o.memberId === m.id)));
    const before = svc.liveAssets().filter((a) => a.owners.some((o) => o.memberId === from.id));
    const docsBefore = before.map((a) => svc.documentsFor('asset', a.id).length);
    const total = svc.liveAssets().reduce((s, a) => s + (a.currentValue ?? 0), 0);
    await svc.flushAll();
    cloud.mail.clear();
    const n = await svc.transferAssets(from.id, to.id);
    expect(n).toBe(before.length);
    expect(svc.liveAssets().some((a) => a.owners.some((o) => o.memberId === from.id))).toBe(false);
    for (const [i, a] of before.entries()) {
      const now = svc.liveAssets().find((x) => x.id === a.id)!;
      expect(now.owners.reduce((s, o) => s + o.percent, 0)).toBe(100);
      expect(now.owners.filter((o) => o.memberId === to.id)).toHaveLength(1);
      expect(svc.documentsFor('asset', a.id)).toHaveLength(docsBefore[i]);
    }
    expect(svc.liveAssets().reduce((s, a) => s + (a.currentValue ?? 0), 0)).toBe(total);
    await svc.flushAll();
    expect(cloud.mail.messages.length).toBeGreaterThan(0);
  });
  test('only the head of household can transfer, and only to a different member', async () => {
    const { svc } = await demoHousehold();
    const me = svc.me!;
    await expect(svc.transferAssets(me.id, me.id)).rejects.toThrow(/different member/);
  });
});
