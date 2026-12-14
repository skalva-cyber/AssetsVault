import { readFileSync } from 'fs';
import { join } from 'path';

const page = (n: string) => readFileSync(join(__dirname, '..', 'public', `${n}.html`), 'utf8');

describe('public privacy and terms pages', () => {
  test('both pages exist, fit a phone and link to each other', () => {
    for (const [n, other] of [['privacy', 'terms'], ['terms', 'privacy']]) {
      const html = page(n);
      expect(html).toContain('name="viewport" content="width=device-width, initial-scale=1"');
      expect(html).toContain(`href="/${other}.html"`);
    }
  });
  test('privacy page states the scope limits the app promises', () => {
    const html = page('privacy');
    expect(html).toMatch(/Tracking only/);
    expect(html).toMatch(/medical/);
    expect(html).toMatch(/read-only/);
    expect(html).toMatch(/Chinese companies/);
  });
  test('terms page covers advice, warranty and the legal-review note', () => {
    const html = page('terms');
    expect(html).toMatch(/No financial, legal or tax advice/);
    expect(html).toMatch(/as is/);
    expect(html).toMatch(/not legal advice/);
  });
});
