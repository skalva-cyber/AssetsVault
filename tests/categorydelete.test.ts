import { makeCloud, newHousehold } from './support/harness';
import { NO_ACQUISITION } from '../src/core/categories';

describe('custom category delete', () => {
  test('refused while assets use it, then deleted and hidden', async () => {
    const svc = await newHousehold(makeCloud());
    const c = await svc.addCustomCategory({ label: 'Art', icon: '🖼️', fields: [], docTypes: [], recommendedDocs: [] });
    const a = await svc.addAsset({ categoryId: c.id, title: 'Painting', owners: [{ memberId: svc.me!.id, percent: 100 }], currentValue: 10 });
    await expect(svc.deleteCustomCategory(c.id)).rejects.toThrow(/still has 1 asset/);
    await svc.deleteAsset(a.id);
    await svc.deleteCustomCategory(c.id);
    expect(svc.categories.find((x) => x.id === c.id)).toBeUndefined();
  });

  test('built-in categories cannot be deleted', async () => {
    const svc = await newHousehold(makeCloud());
    await expect(svc.deleteCustomCategory('bank')).rejects.toThrow(/Only custom/);
  });
});

test('bank accounts and loans have no acquisition section (loans taken neither)', () => {
  expect(NO_ACQUISITION).toEqual(['bank', 'loan_individual', 'loan_company', 'liability']);
});
