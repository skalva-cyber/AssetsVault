import { BUILTIN_CATEGORIES } from '../src/core/categories';
import { MISSING, tr, trf } from '../src/lib/i18n';
import { PHRASES } from '../src/lib/phrases';

const LANGS = ['hi', 'te', 'ta', 'kn', 'es', 'fr', 'de', 'pt', 'zh'] as const;
const SKIP = /^(GIA|IGI|HRD|SGL|IFSC|DP ID|PUC|RC|NRE|NRO|FL|IF|VVS1|VVS2|VS1|VS2|SI1|SI2|\d+K|925|[A-K])$/;

describe('Translations', () => {
  test('every row has all 9 languages and the same {placeholders}', () => {
    for (const row of PHRASES) {
      expect(row).toHaveLength(10);
      const ph = (row[0].match(/\{\w+\}/g) ?? []).sort().join();
      for (const cell of row) {
        expect(cell.trim()).not.toBe('');
        expect((cell.match(/\{\w+\}/g) ?? []).sort().join()).toBe(ph);
      }
    }
  });
  test('no English text appears twice', () => {
    const seen = new Set<string>();
    for (const [en] of PHRASES) {
      expect(seen.has(en)).toBe(false);
      seen.add(en);
    }
  });
  test('every category, field, option and document type is translated in every language', () => {
    const words = new Set<string>();
    for (const c of BUILTIN_CATEGORIES) {
      words.add(c.label);
      if (c.labelUS) words.add(c.labelUS);
      for (const f of c.fields) {
        words.add(f.label);
        if (f.labelUS) words.add(f.labelUS);
        for (const o of f.options ?? []) words.add(o);
      }
      for (const d of c.docTypes) words.add(d);
    }
    words.add('This routing number is not valid (9 digits, bank checksum)');
    words.add('This VIN is not valid (17 characters, check digit)');
    MISSING.clear();
    for (const l of LANGS) for (const w of words) if (!SKIP.test(w)) tr(w, l);
    expect([...MISSING]).toEqual([]);
  });
  test('patterns fill in values and translate app words inside them', () => {
    expect(tr('Missing: Sale deed · Property tax receipt', 'hi')).toBe('छूटा: बिक्री विलेख · संपत्ति कर रसीद');
    expect(tr('Lands (2)', 'es')).toBe('Terrenos (2)');
    expect(tr('🏦 Bank Accounts', 'de')).toBe('🏦 Bankkonten');
    expect(tr('Add asset for Ravi', 'fr')).toBe('Ajouter un bien pour Ravi');
    expect(trf('Last backup was {n} days ago', { n: 40 }, 'ta')).toBe('கடைசிக் காப்புப்பிரதி 40 நாட்களுக்கு முன்');
    expect(tr('Save asset', 'en')).toBe('Save asset');
  });
  test('names and other data stay as typed', () => {
    expect(tr('Ravi', 'hi')).toBe('Ravi');
    expect(tr('Flat 302, Green Meadows, Hyderabad', 'zh')).toBe('Flat 302、Green Meadows、Hyderabad');
  });
});
