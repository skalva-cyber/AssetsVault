import { datesIn, guessDocMeta } from '../src/core/docmeta';

describe('reading dates and numbers off a document', () => {
  it('understands common date styles', () => {
    expect(datesIn('Valid till 05/03/2031')).toEqual(['2031-03-05']);
    expect(datesIn('2030-12-31')).toEqual(['2030-12-31']);
    expect(datesIn('Date: 7 Aug 2024')).toEqual(['2024-08-07']);
  });
  it('picks the expiry, issue date and policy number by their labels', () => {
    const g = guessDocMeta('LIFE INSURANCE\nPolicy No: LIC-88213456\nDate of issue: 12/04/2019\nMaturity date: 12/04/2044');
    expect(g).toEqual({ docNumber: 'LIC-88213456', issueDate: '2019-04-12', expiryDate: '2044-04-12' });
  });
  it('uses the later of two unlabelled future dates as the expiry', () => {
    expect(guessDocMeta('PASSPORT\n01/02/2022\n31/01/2032').expiryDate).toBe('2032-01-31');
  });
});
