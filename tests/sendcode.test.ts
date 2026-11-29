import { message, rateLimited } from '../api/send-code';
import { isDemoAddress } from '../src/core/demoAddress';

describe('real sign-in code email', () => {
  test('the email holds only the code and a fixed message', () => {
    const m = message('123456');
    expect(m.subject).toBe('123456 is your AssetsVault sign-in code');
    expect(m.text).toContain('expires in 10 minutes');
    expect(m.html).toContain('123456');
  });
  test('each address gets at most 5 codes per 10 minutes', () => {
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(rateLimited('a@b.com', t + i)).toBe(false);
    expect(rateLimited('a@b.com', t + 10)).toBe(true);
    expect(rateLimited('other@b.com', t + 10)).toBe(false);
    expect(rateLimited('a@b.com', t + 10 * 60_000 + 10)).toBe(false);
  });
  test('the demo family never gets real email', () => {
    expect(isDemoAddress('ravi@example.com')).toBe(true);
    expect(isDemoAddress('someone@gmail.com')).toBe(false);
  });
});
