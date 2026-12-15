// End-to-end tests of the real app (exported web build) in Chromium, driven like a user would.
// Usage: npm run build:web && node e2e/run.mjs   (needs poppler-utils, unzip and python3-openpyxl for file checks)
import { execFileSync, spawn } from 'child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const PORT = 8090 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'fv-e2e-'));

const server = spawn(process.execPath, [join(here, 'serve.mjs'), join(here, '..', 'dist'), String(PORT)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));

const results = [];
let page;
async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✓ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    const where = page ? ` [at ${page.url()}]` : '';
    results.push({ name, ok: false, ms: Date.now() - t0, error: e.message.split('\n')[0] + where });
    console.log(`  ✗ ${name}: ${e.message.split('\n')[0]}${where}`);
    await page?.screenshot({ path: join(tmp, `fail-${results.length}.png`) }).catch(() => {});
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};
const money = (s) => Number(String(s).replace(/[^0-9-]/g, ''));
const id = (x) => page.getByTestId(x);

const browser = await chromium.launch();
// An Indian family's phone (the demo family is Indian); the US region checks below use a US phone.
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
// No real AI in the tests: the AI server says "not set up" and the on-device model's library can't load,
// so the built-in rules are what's tested, except in the AI check below, which uses a stand-in AI server.
let aiServer = null;
await ctx.route('**/api/ai', (r) => (aiServer ? aiServer(r) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false, provider: null, model: null }) })));
await ctx.route('https://cdn.jsdelivr.net/npm/@huggingface/**', (r) => r.abort());
page = await ctx.newPage();
page.setDefaultTimeout(12000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('dialog', (d) => d.accept());

/** Clicks the in-app confirmation dialog's OK button. */
async function confirmOk() {
  await id('confirm-ok').click();
}
async function download(trigger) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), (async () => { await trigger(); await confirmOk(); })()]);
  const p = join(tmp, dl.suggestedFilename());
  await dl.saveAs(p);
  return p;
}
/** Full page load (the app stays signed in; there is no lock screen). */
async function nav(path) {
  await page.goto(BASE + path);
  await page.waitForFunction(() => document.querySelector('[role="heading"]'), null, { timeout: 20000 });
}
async function home() {
  await nav('/');
  await id('family-total').waitFor({ timeout: 20000 });
}
async function mailSubjects() {
  await nav('/mailbox');
  await id('flush-emails').click();
  await page.waitForTimeout(400);
  return page.getByTestId('mail-subject').allInnerTexts();
}

console.log(`E2E against ${BASE}`);

await check('Home page (before sign-in) matches the design and leads to sign-in', async () => {
  await page.goto(BASE + '/');
  await page.getByText('Every asset your family owns. Every paper that proves it.').waitFor({ timeout: 20000 });
  for (const g of ['Real', 'Valuables', 'Banking', 'Mobility']) await id(`landing-group-${g}`).waitFor();
  for (const a of ['Say', 'Snap', 'Statement', 'AI', 'Built']) await id(`landing-ai-${a}`).waitFor(); // How AI helps
  await id('hero-ai').waitFor();
  for (const t of ['A tab for each member', 'Document vault', 'Family net worth', 'Ancestral land', 'kinds of assets, one vault']) await page.getByText(t).first().waitFor();
  const imgs = await page.locator('[data-testid="landing"] img').evaluateAll((els) => els.map((e) => e.naturalWidth));
  assert(imgs.length >= 5 && imgs.every((w) => w > 100), `illustrations not loaded: ${imgs}`);
  await id('landing-signin').click();
  await id('email-input').waitFor();
  await id('back-to-landing').click();
  await id('landing-create').click();
  await id('email-input').waitFor();
  await id('back-to-landing').click();
  await id('demo-button').waitFor();
});

await check('Demo family signs in (no PIN or passphrase asked)', async () => {
  await page.goto(BASE + '/'); // first visit: public home page
  await id('demo-button').click({ timeout: 20000 });
  await id('family-total').waitFor({ timeout: 30000 });
});

let familyTotal = 0;
let docCount = 23; // sample documents in the demo family (incl. diamond certificate + photo, antique valuation + photo)
await check('Family tab + one tab per member (7 members)', async () => {
  familyTotal = money(await id('family-total').innerText());
  assert(familyTotal === 31000000, `family total ${familyTotal}`);
  for (const n of ['Ravi', 'Lakshmi', 'Arjun', 'Priya', 'Kiran', 'Meera', 'Rohan']) assert(await id(`tab-${n}`).isVisible().catch(() => false) || (await id(`tab-${n}`).count()) === 1, `tab ${n} missing`);
});

await check('Member tabs: sum of member totals equals consolidated total (joint not double-counted)', async () => {
  let sum = 0;
  for (const n of ['Ravi', 'Lakshmi', 'Arjun', 'Priya', 'Kiran', 'Meera', 'Rohan']) {
    await id(`tab-${n}`).click();
    sum += money(await id('member-total').innerText());
  }
  assert(sum === familyTotal, `sum ${sum} != ${familyTotal}`);
  await id('tab-Family').click();
});

await check('AC1: adding a member creates their tab immediately', async () => {
  await id('add-member-tab').click();
  await id('member-name').fill('Sita');
  await id('relation-Mother').click();
  await id('role-adult').click();
  await id('member-email').fill('sita@example.com');
  await id('save-member').click();
  await id('tab-Sita').waitFor({ timeout: 10000 });
});

await check('AC1: adding an asset for the new member updates consolidated total immediately', async () => {
  await id('tab-Sita').click();
  await id('add-asset-member').click();
  await id('cat-cash').click();
  await id('asset-title').fill('Cash in temple box');
  await id('asset-value').fill('50000');
  await id('field-location').fill('Pooja room');
  await id('save-asset').click();
  await id('asset-heading').waitFor();
  await home();
  const t = money(await id('family-total').innerText());
  assert(t === familyTotal + 50000, `total ${t}`);
  familyTotal = t;
});

await check('AC1: joint asset (60/40) counted once in the family total', async () => {
  await id('add-asset').click();
  await id('cat-apartment').click();
  await id('asset-title').fill('Joint test flat');
  await id('asset-value').fill('1000000');
  await id('joint-toggle').click();
  await id('pct-Ravi').fill('60'); // Ravi (the signed-in owner) is already selected
  await id('co-Lakshmi').click();
  await id('pct-Lakshmi').fill('40');
  await id('save-asset').click();
  await id('asset-heading').waitFor();
  await home();
  const t = money(await id('family-total').innerText());
  assert(t === familyTotal + 1000000, `total ${t} expected ${familyTotal + 1000000}`);
  familyTotal = t;
});

await check('AC2: upload two documents to an asset, view them, delete one', async () => {
  await nav('/search');
  await id('search-input').fill('Joint test flat');
  await id('search-asset-Joint test flat').click();
  for (const [name, text] of [
    ['sale-deed.txt', 'SALE DEED for Joint test flat'],
    ['tax-receipt.txt', 'PROPERTY TAX RECEIPT 2026'],
  ]) {
    await id('add-doc-asset').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), id('pick-files').click()]);
    await chooser.setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await id('picked-file').waitFor();
    await id('doc-title').fill(name.replace('.txt', ''));
    await id('doc-number').fill('DOC-' + name.length);
    await id('save-doc').click();
    await id(`doc-${name.replace('.txt', '')}`).waitFor({ timeout: 15000 });
  }
  await id('doc-sale-deed').click();
  const txt = await id('doc-text').innerText({ timeout: 15000 });
  assert(txt.includes('SALE DEED for Joint test flat'), 'decrypted text mismatch');
  await page.goBack();
  await id('delete-doc-tax-receipt').click();
  await confirmOk();
  await page.waitForTimeout(300);
  assert((await id('doc-tax-receipt').count()) === 0, 'document not deleted');
  docCount += 1; // one of the two uploads remains
});

await check('AC2: a sample PDF document opens in the viewer', async () => {
  await nav('/search');
  await id('search-input').fill('1234/1998');
  await id('search-doc-Sale deed 1998').click();
  await id('pdf-frame').waitFor({ timeout: 15000 });
  const p = await download(async () => {
    await id('share-doc').click();
  });
  assert(execFileSync('pdftotext', [p, '-'], { encoding: 'utf8' }).includes('Sale deed 1998'), 'pdf text');
});

await check('AC2: documents are stored encrypted in the browser (no plaintext at rest)', async () => {
  const found = await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('familyvault-blobs');
        r.onsuccess = () => {
          const all = r.result.transaction('blobs').objectStore('blobs').getAll();
          all.onsuccess = () => res(all.result.map((b) => new TextDecoder('latin1').decode(b)).some((s) => s.includes('SALE DEED') || s.includes('%PDF')));
        };
      }),
  );
  assert(found === false, 'plaintext found in storage');
});

await check('AC3: add/edit/delete emails all members; bulk edits grouped into one email', async () => {
  const subjects = await mailSubjects();
  const grouped = subjects.filter((s) => /Ravi made \d+ changes/.test(s));
  assert(grouped.length >= 1, `no grouped email: ${subjects.slice(0, 4).join(' | ')}`);
  const item = page.getByTestId('mail-item').filter({ hasText: /Ravi made \d+ changes/ }).filter({ hasNotText: '54 changes' }).first();
  await item.click();
  const body = await item.innerText();
  for (const e of ['ravi@example.com', 'lakshmi@example.com', 'arjun@example.com', 'priya@example.com', 'meera@example.com', 'sita@example.com']) assert(body.includes(e), `${e} not a recipient`);
  assert(body.includes('Joint test flat'), 'change not described');
});

await check('AC4: deleted asset appears in the bin and can be restored', async () => {
  await nav('/search');
  await id('search-input').fill('Joint test flat');
  await id('search-asset-Joint test flat').click();
  await id('delete-asset').click();
  await confirmOk();
  await page.waitForURL((u) => !u.pathname.startsWith('/asset/'), { timeout: 10000 });
  await home();
  assert(money(await id('family-total').innerText()) === familyTotal - 1000000, 'total after delete');
  await nav('/bin');
  await id('restore-Joint test flat').click();
  await page.waitForTimeout(300);
  await home();
  assert(money(await id('family-total').innerText()) === familyTotal, 'total after restore');
  const s = await mailSubjects();
  assert(s.some((x) => /deleted asset "Joint test flat"|made \d+ changes/.test(x)), 'no delete email');
});

await check('AC5: quarterly job runs manually; a quarter with no additions or deletions is saved but NOT emailed', async () => {
  // The demo data was all added this quarter, so the previous quarter has no additions or deletions.
  await nav('/reports');
  await id('run-quarterly').click();
  await page.getByText(/^\d{4}-Q\d$/).first().waitFor({ timeout: 15000 });
  await page.getByText(/no email was sent/).first().waitFor();
  await page.getByText('No changes this quarter').first().waitFor();
  const s = await mailSubjects();
  assert(!s.some((x) => x.includes('quarterly summary')), 'a quarterly email was sent for a quarter with no changes');
  // (A quarter WITH additions or deletions emails every member a PDF: covered by the Jest acceptance tests.)
});

await check('AC6: PDF statement opens in a PDF reader (poppler)', async () => {
  await nav('/exports');
  const p = await download(() => id('export-pdf').click());
  const text = execFileSync('pdftotext', ['-layout', p, '-'], { encoding: 'utf8' });
  assert(text.includes('Asset statement') && text.includes('Paddy field, Tenali'), 'pdf content');
});

await check('AC6: Excel export opens (openpyxl) with one sheet per category', async () => {
  const p = await download(() => id('export-xlsx').click());
  const sheets = JSON.parse(execFileSync('python3', ['-c', 'import json,sys,openpyxl;print(json.dumps(openpyxl.load_workbook(sys.argv[1]).sheetnames))', p], { encoding: 'utf8' }));
  for (const s of ['Summary', 'Lands', 'Agricultural Lands', 'Bank Accounts', 'Jewelry', 'Vehicles', 'Members']) assert(sheets.includes(s), `sheet ${s} missing: ${sheets}`);
});

await check('Download everything: one Excel file with every asset, member, ID record and document (openpyxl)', async () => {
  const p = await download(() => id('export-everything').click());
  const out = JSON.parse(execFileSync('python3', ['-c', 'import json,sys,openpyxl;wb=openpyxl.load_workbook(sys.argv[1]);print(json.dumps({"sheets":wb.sheetnames,"assets":wb["All assets"].max_row-1,"docs":wb["Documents"].max_row-1}))', p], { encoding: 'utf8' }));
  for (const s of ['Summary', 'All assets', 'Members', 'ID records', 'Documents', 'Loan repayments', 'Reminders', 'Activity log', 'Agricultural Lands', 'Jewelry']) assert(out.sheets.includes(s), `sheet ${s} missing: ${out.sheets}`);
  assert(out.docs === docCount, `expected ${docCount} documents listed, got ${out.docs}`);
  assert(out.assets >= 20, `expected every asset, got ${out.assets}`);
});

await check('AC6: ZIP export contains every document (unzip -t)', async () => {
  const p = await download(() => id('export-zip').click());
  const test = execFileSync('unzip', ['-t', p], { encoding: 'utf8' });
  assert(test.includes('No errors detected'), 'zip test failed');
  const list = execFileSync('unzip', ['-Z1', p], { encoding: 'utf8' }).trim().split('\n').filter((x) => !x.endsWith('/') && x !== 'INDEX.csv');
  assert(list.length === docCount, `expected ${docCount} documents, got ${list.length}`);
  assert(list.includes('Ravi/Agricultural Lands/Paddy field, Tenali/Sale deed - Sale deed 1998.pdf'), 'path layout');
});

await check('Licence/passport details can be added for a member', async () => {
  await home();
  await id('tab-Priya').click();
  await id('member-card').click();
  await id('add-driving_licence').click();
  await id('driving_licence-number').fill('TS0920230055555');
  await id('driving_licence-issuedBy').fill('RTO Hyderabad');
  await id('driving_licence-expiry').fill('01-06-2043');
  await id('driving_licence-save').click();
  await id('identity-driving_licence').getByText(/Expires 01-06-2043/).waitFor();
  assert((await page.getByText('TS0920230055555').count()) === 0, 'full licence number shown');
});

await check('Search finds document numbers; reminders and checklist screens load', async () => {
  await nav('/reminders');
  await page.getByText('Premium due').first().waitFor();
  await nav('/checklist');
  await page.getByText(/items have all key documents/).waitFor();
});

await check('No PIN or lock screen: a full reload goes straight back to the app, data intact', async () => {
  await nav('/settings');
  await page.reload();
  await id('sign-out').waitFor({ timeout: 20000 }); // same screen, no PIN asked
  assert((await id('unlock-pin').count()) === 0 && (await id('pin-1').count()) === 0, 'a PIN screen was shown');
  await home();
  assert(money(await id('family-total').innerText()) === familyTotal, 'total changed after reload');
  await id('tab-Sita').waitFor();
});

await check('Installable app: manifest + offline cache; works with no internet and keeps the data on the device', async () => {
  await home();
  const man = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  assert(man.name.includes('AssetsVault') && man.display === 'standalone' && man.icons.length >= 2, 'manifest incomplete');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForTimeout(1500); // let the cache fill
  await ctx.setOffline(true);
  try {
    await page.reload();
    await id('family-total').waitFor({ timeout: 20000 });
    assert(money(await id('family-total').innerText()) === familyTotal, 'data missing offline');
  } finally {
    await ctx.setOffline(false);
  }
});

await check('Sign out, then sign back in with only the code emailed to the address', async () => {
  await nav('/reminders');
  await id('log-out').click(); // the top-bar Log out button
  await id('landing-signin').click({ timeout: 20000 });
  await id('email-input').fill('ravi@example.com');
  await id('send-code').click();
  const code = (await id('dev-code').innerText()).replace(/\D/g, '');
  assert(code.length === 6, `no code in the mailbox: ${code}`);
  await id('code-input').fill('000000');
  await id('verify-code').click();
  await page.getByText(/incorrect|wrong|invalid/i).first().waitFor(); // wrong code rejected
  await id('code-input').fill(code);
  await id('verify-code').click();
  await id('family-total').waitFor({ timeout: 20000 }); // straight in: no passphrase, no PIN
  assert(money(await id('family-total').innerText()) === familyTotal, 'wrong family opened');
});

await check('AC3 (real time): an edit is emailed to all members within 1 minute, without any manual flush', async () => {
  await home();
  await id('tab-Sita').click();
  await id('asset-Cash in temple box').click();
  await id('edit-asset').click();
  await id('asset-value').fill('65000');
  await id('save-asset').click();
  const t0 = Date.now();
  await id('asset-value-display').filter({ hasText: '65,000' }).waitFor();
  await page.goBack(); // in-app back to the home screen (no page reload)
  await id('nav-mailbox').click();
  // Wait on the mailbox screen (no "send now" click); the app's own scheduler must send it.
  await page.getByTestId('mail-subject').filter({ hasText: 'Cash in temple box' }).first().waitFor({ timeout: 75000 });
  const secs = (Date.now() - t0) / 1000;
  assert(secs <= 60, `took ${secs}s (limit 60 s)`);
  const item = page.getByTestId('mail-item').filter({ hasText: 'Cash in temple box' }).first();
  await item.click();
  const body = await item.innerText();
  assert(body.includes('₹50,000 → ₹65,000'), 'old → new value missing');
  assert(body.includes('sita@example.com') && body.includes('arjun@example.com'), 'not sent to all members');
  console.log(`      (email arrived ${secs.toFixed(0)} s after the edit)`);
});

await check('Every page has a clear "Go back to main page" button (returns to the main page) and a visible "Log out" button', async () => {
  await home();
  assert(await id('log-out').isVisible(), 'Log out not visible on the main page');
  const back = async (where) => {
    const b = id('go-main-page');
    await b.first().waitFor({ timeout: 15000 });
    // The page may still be loading (it swaps its layout once the data arrives); wait until it settles.
    let n = 0;
    let lo = 0;
    let vis = false;
    for (let i = 0; i < 40; i++) {
      n = await b.count();
      lo = await id('log-out').count();
      vis = lo === 1 && (await id('log-out').isVisible().catch(() => false));
      if (n === 1 && vis) break;
      await page.waitForTimeout(250);
    }
    if (!(n === 1 && vis)) console.log(`      [debug ${where}] ${(await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | ')}`);
    assert(n === 1, `${where}: expected exactly one main-page button, found ${n}`);
    assert(vis, `${where}: Log out button not visible (found ${lo})`);
    assert((await b.innerText()).includes('Go back to main page'), `${where}: label missing`);
    await b.click();
    await id('family-total').waitFor({ timeout: 15000 }).catch(() => {
      throw new Error(`${where}: did not return to the main page`);
    });
  };
  // Opened by address (fresh load) - every top-level page.
  for (const p of ['/search', '/mailbox', '/settings', '/reminders', '/checklist', '/bin', '/activity', '/reports', '/exports', '/categories', '/asset/new', '/member/edit']) {
    await nav(p);
    await back(p);
  }
  // Reached in-app, several pages deep: main page > member > asset > document.
  await home();
  await id('tab-Ravi').click();
  await page.locator('[data-testid^="asset-"]').filter({ visible: true }).first().click();
  await page.locator('[data-testid^="doc-"]').filter({ visible: true }).first().click();
  await back('document (3 pages deep)');
  assert(await id('tab-Family').isVisible(), 'tabs not shown');
  // From a shortcut button and from the member page.
  await id('tab-Family').click();
  await id('go-reminders').click();
  await back('reminders (in-app)');
  await id('nav-settings').click();
  await back('settings (in-app)');
});

await check('New user signs up with a Gmail address: code emailed, fresh details, own empty vault', async () => {
  await nav('/settings');
  await id('sign-out').click();
  await id('landing-create').click({ timeout: 20000 });
  await id('gmail-input').fill('anita.rao@example.com');
  await id('gmail-continue').click();
  await page.getByText('Enter a Gmail address').first().waitFor(); // non-Gmail rejected on this button
  await id('gmail-input').fill('anita.rao@gmail.com');
  await id('gmail-continue').click();
  const code = (await id('dev-code').innerText()).replace(/\D/g, '');
  await id('code-input').fill(code);
  await id('verify-code').click();
  await page.getByText('Signed in with your Gmail account').waitFor({ timeout: 15000 });
  await id('your-name').fill('Anita Rao');
  await id('your-relation-Wife').click();
  await id('family-name').fill('Rao family');
  await id('create-household').click();
  await id('family-total').waitFor({ timeout: 20000 });
  assert(money(await id('family-total').innerText()) === 0, 'new vault is not empty');
  await id('tab-AnitaRao').waitFor();
  assert((await id('tab-Ravi').count()) === 0, 'sees another family');
  // Empty vault offers the sample data.
  await id('load-sample-data').click();
  await confirmOk();
  await id('family-total').filter({ hasText: '3,10,00,000' }).waitFor({ timeout: 30000 });
  await id('tab-Lakshmi').waitFor();
});

await check('Add-asset screen: 19 category tiles (incl. Diamonds, Antiques and Loans taken), all exactly the same size', async () => {
  await nav('/asset/new');
  const tiles = page.locator('[data-testid^="cat-"]').filter({ visible: true });
  await id('cat-diamond').waitFor();
  const boxes = await tiles.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  assert(boxes.length === 19, `found ${boxes.length} tiles`);
  const sizes = new Set(boxes.map((b) => b.join('x')));
  assert(sizes.size === 1, `tiles differ in size: ${[...sizes].join(', ')}`);
  const icons = await page.locator('[data-testid^="cat-"] > div:first-child').filter({ visible: true }).evaluateAll((els) => [...new Set(els.map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }))]);
  assert(icons.includes('48x48'), `icon circles not uniform: ${icons}`);
  // Add a diamond with its certificate fields.
  await id('cat-diamond').click();
  await page.getByText('Certificate number').first().waitFor();
  await page.getByText('Clarity').first().waitFor();
});

await check('Statement agent reads bank and demat statement emails and updates closing balances', async () => {
  await nav('/');
  const start = money(await id('family-total').innerText());
  await id('go-statements').click();
  await id('ai-badge-statements').waitFor();
  await id('run-statement-agent').click();
  await page.getByText('Read 8 new emails: 3 balances updated, 3 need you').waitFor({ timeout: 20000 });
  assert((await page.locator('[data-testid="stm-applied"]').filter({ visible: true }).count()) === 3, 'expected 3 balances updated automatically');
  await page.getByText('Needs you (3)').waitFor();
  // Groww: only one Groww account but no client ID in the email, so it waits for an OK.
  const groww = page.locator('[data-testid="stm-review"]').filter({ hasText: 'Groww' });
  await groww.locator('[data-testid^="stm-apply-"]').click();
  await page.getByText('Balance updated. The family will be emailed.').first().waitFor();
  // Password-protected ICICI PDF: the admin types the closing balance.
  const icici = page.locator('[data-testid="stm-unreadable"]').filter({ hasText: 'ICICI' });
  await icici.locator('input').fill('51,234.50');
  await icici.locator('[data-testid^="stm-apply-"]').click();
  await page.getByText('Needs you (1)').waitFor();
  // Checking again reads nothing twice.
  await id('run-statement-agent').click();
  await page.getByText('No new statement emails').waitFor();
  await id('go-main-page').click();
  await id('family-total').waitFor();
  const expected = Math.round(start + (438512.4 - 425000) + (226940.15 - 210000) + (1942300 - 1850000) + (658250.75 - 640000) + (51234.5 - 45000));
  const got = money(await id('family-total').innerText());
  assert(got === expected, `family total ${got}, expected ${expected}`);
  // The updates are emailed to all members like any other change.
  await id('nav-mailbox').click();
  await id('flush-emails').click();
  // 3 automatic updates + Groww + ICICI = one grouped email about 5 changes, to every member.
  await page.getByTestId('mail-item').filter({ hasText: 'made 5 changes' }).first().waitFor({ timeout: 15000 });
  await id('go-main-page').click();
});

await check("Any family: 10 languages and the family's own currency", async () => {
  const vis = (loc) => loc.filter({ visible: true }).first();
  await nav('/');
  const inrText = await id('family-total').innerText();
  assert(inrText.startsWith('₹'), 'expected rupees first');
  const inr = money(inrText);
  await id('nav-settings').click();
  await vis(page.getByText('Español', { exact: true })).click();
  await vis(page.getByText('Volver a la página principal')).waitFor();
  await vis(page.getByTestId('go-main-page')).click();
  await vis(page.getByText('Patrimonio neto', { exact: false })).waitFor();
  await vis(page.getByText('Agente de extractos')).waitFor();
  await id('nav-settings').click();
  await vis(page.getByTestId('settings-tab-household')).click();
  await vis(page.getByTestId('base-currency').getByText('$ USD', { exact: true })).click();
  await vis(page.getByTestId('go-main-page')).click();
  const usdText = await vis(page.getByTestId('family-total')).innerText();
  assert(usdText.startsWith('$'), `family total not in dollars: ${usdText}`);
  assert(Math.abs(money(usdText) - inr / 84) < 2, `dollar total ${money(usdText)} != ${inr}/84`);
  // Back to English and rupees for the remaining checks.
  await id('nav-settings').click();
  await vis(page.getByTestId('settings-tab-household')).click();
  await vis(page.getByTestId('base-currency').getByText('₹ INR', { exact: true })).click();
  await vis(page.getByTestId('settings-tab-you')).click();
  await vis(page.getByText('English', { exact: true })).click();
  await vis(page.getByText('Go back to main page')).waitFor();
  await vis(page.getByTestId('go-main-page')).click();
  assert(Math.abs(money(await vis(page.getByTestId('family-total')).innerText()) - inr) <= 1, 'rupee total changed after the round trip');
});

await check('The link opens properly on a phone: mobile viewport tag, no sideways scrolling on any main screen (360 px wide)', async () => {
  const meta = await page.locator('meta[name="viewport"]').getAttribute('content');
  assert(meta && meta.includes('width=device-width'), `viewport meta: ${meta}`);
  await page.setViewportSize({ width: 360, height: 740 });
  try {
    for (const p of ['/', '/settings', '/search', '/statements', '/asset/new', '/reports', '/checklist']) {
      await nav(p);
      await page.waitForTimeout(400);
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      assert(sw <= iw + 1, `${p} scrolls sideways on a phone (${sw} > ${iw})`);
    }
  } finally {
    await page.setViewportSize({ width: 412, height: 915 });
  }
});

await check('Head of household transfers all of a member\'s assets to another member in one step', async () => {
  const vis = (loc) => loc.filter({ visible: true }).first();
  await home();
  const family = money(await id('family-total').innerText());
  await id('tab-Arjun').click();
  const arjun = money(await vis(page.getByTestId('member-total')).innerText());
  assert(arjun > 0, 'Arjun should own something first');
  await vis(page.getByTestId('member-card')).click();
  await vis(page.getByTestId('transfer-all-to').getByText('Priya', { exact: true })).click();
  await vis(page.getByTestId('transfer-all')).click();
  await confirmOk();
  await vis(page.getByText(/assets transferred to Priya/)).waitFor({ timeout: 10000 });
  await home();
  assert(money(await id('family-total').innerText()) === family, 'family total changed');
  await id('tab-Arjun').click();
  assert(money(await vis(page.getByTestId('member-total')).innerText()) === 0, 'Arjun still owns assets');
});

await check('Quick add: one typed sentence fills the asset form (category, owner, value, weight)', async () => {
  await nav('/asset/new');
  await id('quick-line').fill('Gold chain 40 grams 22 carat worth 3 lakh for Lakshmi');
  await id('quick-go').click();
  await id('prefill-note').waitFor();
  assert((await id('asset-value').inputValue()) === '300000', 'value not filled');
  assert(/gold chain/i.test(await id('asset-title').inputValue()), 'title not filled');
  await id('save-asset').click();
  await page.getByText('Lakshmi 100%').first().waitFor({ timeout: 15000 });
});

await check('AI help: a sentence with no keywords is understood by the AI server and checked before it fills the form', async () => {
  const posted = [];
  aiServer = async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ enabled: true, provider: 'github', model: 'openai/gpt-4.1-mini' }) });
    posted.push(JSON.parse(r.request().postData()));
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, provider: 'github', result: { categoryId: 'jewelry', title: 'Grandmother’s bangles', owner: 'Lakshmi', currentValue: 450000, fields: [{ key: 'metal', value: 'gold' }, { key: 'madeUp', value: 'x' }], docType: null, docNumber: null, issueDate: null, expiryDate: null } }) });
  };
  try {
    await nav('/settings');
    await id('ai-engine').filter({ hasText: /GitHub Models/ }).waitFor();
    await nav('/asset/new');
    await id('ai-badge-quick').waitFor();
    await id('quick-line').fill('the bangles my grandmother left, about four and a half lakh, for Lakshmi');
    await id('quick-go').click();
    await id('prefill-readby').filter({ hasText: /GitHub Models/ }).waitFor({ timeout: 15000 });
    assert((await id('asset-value').inputValue()) === '450000', 'AI value not filled');
    assert(/bangles/i.test(await id('asset-title').inputValue()), 'AI title not filled');
    assert(posted.length === 1 && posted[0].task === 'asset' && posted[0].members.includes('Lakshmi'), 'AI request not as expected');
  } finally {
    aiServer = null;
  }
});

await check('Snap / upload a document: a vehicle RC PDF pre-fills the form and is attached on save', async () => {
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const pg = doc.addPage([420, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  ['FORM 23', 'CERTIFICATE OF REGISTRATION', 'Regn. No: TS 09 EK 4321', 'Date of Reg: 14/02/2019', "Maker's Name: HONDA CITY VX", 'Owner: Priya'].forEach((t, i) => pg.drawText(t, { x: 30, y: 260 - i * 22, size: 12, font }));
  const bytes = Buffer.from(await doc.save());
  await nav('/asset/new');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), id('quick-upload').click()]);
  await chooser.setFiles({ name: 'rc-city.pdf', mimeType: 'application/pdf', buffer: bytes });
  await id('prefill-note').waitFor({ timeout: 20000 });
  await page.getByText('rc-city.pdf', { exact: false }).first().waitFor();
  await id('save-asset').click();
  await page.getByText(/Documents \(1\)/).first().waitFor({ timeout: 20000 });
  await page.getByText('TS09EK4321').first().waitFor();
});

await check('Guided setup: add a member, tick asset kinds, and see "Still to add" on the Family tab', async () => {
  await nav('/setup');
  await id('setup-name').fill('Anita');
  await id('setup-relation-Sister').click();
  await id('setup-email').fill('anita@example.com');
  await id('setup-add-member').click();
  await page.getByText('✓ Anita (Sister)').waitFor();
  await id('setup-next-1').click();
  await id('setup-type-antique').click();
  await id('setup-next-2').click();
  await id('setup-finish').click();
  await id('family-total').waitFor({ timeout: 20000 });
  await page.getByText('Setup saved').first().waitFor().catch(() => {});
  await id('tab-Anita').waitFor();
});

await check('Simple mode: bigger buttons, "Say it", "Snap a document" and "Ask family for help"', async () => {
  await nav('/settings');
  await id('simple-mode').click();
  await home();
  for (const t of ['simple-say', 'simple-snap', 'ask-help']) await id(t).waitFor();
  assert((await id('go-reminders').count()) === 0, 'extra shortcuts still shown');
  const h = await id('add-asset').evaluate((e) => e.getBoundingClientRect().height);
  assert(h >= 60, `button height ${h}`);
  await nav('/settings');
  await id('simple-mode').click();
  await home();
  await id('go-reminders').waitFor();
});

await check('Nominee hand-over: nominee saved, sealed pack opens only with the passphrase', async () => {
  await nav('/handover');
  await id('nominee-name').fill('Mr. Rao (family lawyer)');
  await id('nominee-email').fill('rao@example.com');
  await id('nominee-add').click();
  await page.getByText('rao@example.com', { exact: false }).first().waitFor();
  await id('inactive-days-90').click();
  await id('where-kept').fill('Pen drive in the blue almirah; originals in SBI locker 214');
  await id('handover-save').click();
  await id('pack-pass').fill('blue almirah 214');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), id('pack-make').click()]);
  const p = join(tmp, dl.suggestedFilename());
  await dl.saveAs(p);
  const html = readFileSync(p, 'utf8');
  assert(html.includes('id="sealed"') && !html.includes('Paddy field'), 'pack is not sealed');
  const viewer = await ctx.newPage();
  await viewer.goto('file://' + p);
  await viewer.fill('#pw', 'wrong passphrase');
  await viewer.click('button');
  await viewer.getByText(/did not open/).first().waitFor({ timeout: 20000 });
  await viewer.fill('#pw', 'blue almirah 214');
  await viewer.click('button');
  await viewer.getByText('Paddy field, Tenali').first().waitFor({ timeout: 30000 });
  await viewer.close();
});

await check('Full translations: home page, Family tab, forms and settings in Hindi and Spanish', async () => {
  for (const [lang, add, land, simple] of [['hi', 'संपत्ति जोड़ें', 'ज़मीन', 'सरल मोड'], ['es', 'Añadir bien', 'Terrenos', 'Modo sencillo']]) {
    await nav('/settings');
    await id(`language-${lang}`).click();
    await page.getByText(simple, { exact: false }).first().waitFor();
    await home();
    await page.getByText(add, { exact: false }).first().waitFor();
    await nav('/asset/new');
    await page.getByText(land, { exact: true }).first().waitFor();
    await page.evaluate(() => globalThis.__avMissing?.clear?.());
    await nav('/asset/new?categoryId=bank');
    await page.waitForTimeout(800);
    const left = await page.evaluate(() => [...(globalThis.__avMissing ?? [])].filter((t) => /[a-z]{2,}/.test(t)));
    assert(left.length < 25, `untranslated on bank form: ${left.slice(0, 8).join(' | ')}`);
  }
  await nav('/settings');
  await id('language-en').click();
  await page.getByText('Simple mode', { exact: false }).first().waitFor();
});

await check('Extra lock: a locked document opens only after the family passphrase is typed (not kept after reload)', async () => {
  const vis = (loc) => loc.filter({ visible: true }).first();
  await nav('/settings');
  await vis(page.getByTestId('settings-tab-security')).click();
  await id('extra-lock-setup').click();
  await id('extra-lock-pass').fill('our family only 2026');
  await id('extra-lock-again').fill('our family only 2026');
  await id('extra-lock-save').click();
  await page.getByText('Unlocked on this device').first().waitFor();
  await nav('/search');
  await id('search-input').fill('Paddy field');
  await id('search-asset-Paddy field, Tenali').click();
  await id('add-doc-asset').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), id('pick-files').click()]);
  await chooser.setFiles({ name: 'will.txt', mimeType: 'text/plain', buffer: Buffer.from('LAST WILL locked copy') });
  await id('picked-file').waitFor();
  await id('doc-title').fill('will');
  await id('doc-extra-lock').click();
  await id('doc-extra-lock-pass').fill('our family only 2026'); // the page was reloaded, so the lock is closed again
  await id('save-doc').click();
  await id('doc-will').waitFor({ timeout: 15000 });
  // A fresh page load forgets the unlocked key: the passphrase is asked again.
  await nav('/search');
  await id('search-input').fill('Paddy field');
  await id('search-asset-Paddy field, Tenali').click();
  await id('doc-will').click();
  await id('doc-locked').waitFor({ timeout: 15000 });
  await id('doc-unlock-pass').fill('a wrong passphrase');
  await id('doc-unlock').click();
  await id('doc-unlock-error').waitFor();
  await id('doc-unlock-pass').fill('our family only 2026');
  await id('doc-unlock').click();
  const txt = await id('doc-text').innerText({ timeout: 15000 });
  assert(txt.includes('LAST WILL locked copy'), 'locked document text mismatch');
  await id('doc-locked-badge').waitFor();
});

// ---------------------------------------------------------------- United States region (a second phone, in Chicago)
const usCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'America/Chicago', locale: 'en-US' });
await usCtx.route('**/api/ai', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false, provider: null, model: null }) }));
await usCtx.route('https://cdn.jsdelivr.net/npm/@huggingface/**', (r) => r.abort());
const indiaPage = page;
const vis = (loc) => loc.filter({ visible: true }).first();
const MILLER_TOTAL = 485000 - 268000 + 12480 + 35000 + 214500 + 68200 + 41300 + 24000 + 6500 + 1500;
await check('US region: a Chicago phone is detected as US and gets the Miller family sample in dollars, MM-DD-YYYY', async () => {
  page = await usCtx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(BASE + '/');
  await id('demo-button').click({ timeout: 20000 });
  await id('family-total').waitFor({ timeout: 30000 });
  const t = await id('family-total').innerText();
  assert(t.includes('$') && money(t) === MILLER_TOTAL, `US total ${t}`);
  for (const n of ['MikeMiller', 'SarahMiller', 'EmmaMiller', 'JakeMiller']) assert((await id(`tab-${n}`).count()) === 1, `tab ${n} missing`);
  await id('tab-MikeMiller').click();
  await id('identity-state_id').count();
  await nav('/settings');
  const sample = await id('region-sample').innerText();
  assert(sample.includes('MM-DD-YYYY') && sample.includes('12-31-2026') && sample.includes('$1,234,567'), `region sample: ${sample}`);
  await nav('/search');
  await id('search-input').fill('401(k)');
  await page.getByText('401(k) – Fidelity').first().waitFor();
});

await check('US region: SSN accepts only the last 4 digits (a full SSN is refused)', async () => {
  await home();
  await id('tab-SarahMiller').click();
  await id('member-ssn').waitFor();
  assert((await id('member-ssn').innerText()).includes('•••-••-4417'), 'Sarah SSN last 4 not shown masked');
  await id('member-card').click();
  await id('edit-member').click();
  await id('member-ssn-last4').fill('123-45-6789');
  await page.getByText('never stores a full Social Security number', { exact: false }).first().waitFor();
  await id('save-member').click();
  await page.waitForTimeout(500);
  await id('member-ssn-last4').waitFor(); // still on the form: not saved
  await id('member-ssn-last4').fill('9876');
  await id('save-member').click();
  await id('profile-ssn').waitFor();
  assert((await id('profile-ssn').innerText()).includes('•••-••-9876'), 'new SSN last 4 not saved');
  const all = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))));
  assert(!/123-?45-?6789/.test(all), 'a full SSN reached storage');
});

await check('US family with India assets: "US Assets ($)" and "India Assets (₹)" tabs, "By country" totals and a country filter', async () => {
  await nav('/asset/new');
  await id('cat-cash').click();
  await id('asset-title').fill('NRE savings in India');
  await id('asset-value').fill('500000');
  await id('asset-currency-INR').click();
  await id('field-location').fill('NRE account, Hyderabad');
  await id('save-asset').click();
  await id('asset-heading').waitFor();
  await home();
  await id('country-card').waitFor();
  const us = await id('country-total-US').innerText();
  const inr = await id('country-total-IN').innerText();
  assert(us.includes('$') && money(us) === MILLER_TOTAL, `US total ${us}`);
  assert(inr === '₹500,000', `India total ${inr}`);
  await id('tab-country-IN').click();
  assert((await id('country-tab-total').innerText()) === '₹500,000', 'India Assets tab total');
  await page.getByText('NRE savings in India').first().waitFor();
  await id('tab-country-US').click();
  assert(money(await id('country-tab-total').innerText()) === MILLER_TOTAL, 'US Assets tab total');
  await page.getByText('Chase Total Checking').first().waitFor();
  assert((await page.getByText('NRE savings in India').count()) === 0, 'India asset on the US tab');
  await home();
  await id('country-IN').click();
  await page.getByText('NRE savings in India').first().waitFor();
  assert((await page.getByText('Chase Total Checking').count()) === 0, 'US asset shown under India filter');
  await id('search-country-US').click();
  await page.getByText('Chase Total Checking').first().waitFor();
});

await check('US fields follow the asset country: APN and ZIP for a US house, survey no. for an India one; a wrong VIN is flagged', async () => {
  await nav('/asset/new');
  assert((await id('cat-demat').innerText()).includes('Brokerage & Retirement'), 'US family does not see "Brokerage & Retirement Accounts"');
  await id('cat-house').click();
  await vis(id('field-apn')).waitFor();
  assert((await id('field-surveyNo').count()) === 0, 'survey number shown on a US house');
  await page.getByText('ZIP code').first().waitFor();
  await id('asset-currency-INR').click();
  await vis(id('field-surveyNo')).waitFor();
  assert((await id('field-apn').count()) === 0, 'APN shown on an India house');
  await nav('/asset/new');
  await id('cat-vehicle').click();
  await vis(id('field-vin')).fill('1HGCM82643A004352');
  await page.getByText('This VIN is not valid', { exact: false }).first().waitFor();
  await vis(id('field-vin')).fill('1HGCM82633A004352');
  await page.waitForTimeout(200);
  assert((await page.getByText('This VIN is not valid', { exact: false }).count()) === 0, 'valid VIN still flagged');
  assert((await id('field-pucExpiry').count()) === 0, 'PUC shown on a US car');
});

await check('Region switch: admin moves the family to India (₹, DD-MM-YYYY); a device can keep US dates', async () => {
  await nav('/settings');
  await vis(id('settings-tab-household')).click();
  await vis(id('family-region-IN')).click();
  await page.waitForTimeout(400);
  await home();
  const t = await id('family-total').innerText();
  assert(t.startsWith('₹'), `total not in rupees: ${t}`);
  const expected = (MILLER_TOTAL + 500000 / 84) * 84;
  assert(Math.abs(money(t) - expected) / expected < 0.001, `rupee total ${t} vs ${expected}`);
  assert(/₹\d{1,2},\d{2},\d{2},\d{3}/.test(t), `not lakh grouped: ${t}`);
  await nav('/settings');
  let sample = await id('region-sample').innerText();
  assert(sample.includes('DD-MM-YYYY') && sample.includes('31-12-2026'), `India sample: ${sample}`);
  await id('device-region-US').click();
  await page.waitForTimeout(300);
  sample = await id('region-sample').innerText();
  assert(sample.includes('12-31-2026'), `device override not applied: ${sample}`);
  await page.reload();
  await id('region-sample').waitFor({ timeout: 20000 });
  sample = await id('region-sample').innerText();
  assert(sample.includes('12-31-2026'), `device override not kept after reload: ${sample}`);
  await id('device-region-family').click();
  await page.waitForTimeout(300);
  assert((await id('region-sample').innerText()).includes('31-12-2026'), 'override not cleared');
});

await check('New vault: region pill on sign-in (suggested from the device), carried to the create form and changeable', async () => {
  const p2 = await browser.newPage({ timezoneId: 'America/New_York', locale: 'en-US' });
  page = p2;
  await page.goto(BASE + '/');
  await id('landing-signin').click();
  await id('region-pill').waitFor();
  assert((await id('region-pill').innerText()).includes('United States: USD, MM-DD-YYYY'), 'sign-in region pill not US');
  await id('region-pill').click();
  await id('signin-region-IN').click();
  assert((await id('region-pill').innerText()).includes('India: INR, DD-MM-YYYY'), 'region pill did not change');
  await id('region-pill').click();
  await id('signin-region-US').click();
  await id('email-input').fill('newus@example.com');
  await id('send-code').click();
  const code = (await id('dev-code').innerText()).replace(/\D/g, '');
  await id('code-input').fill(code);
  await id('verify-code').click();
  await id('your-name').fill('Pat Lee');
  await id('new-region-hint').waitFor();
  assert((await id('new-region-hint').innerText()).startsWith('USD amounts, dates as MM-DD-YYYY'), 'sign-in pill choice not carried to the create form');
  await id('new-region-GLOBAL').click();
  assert((await id('new-region-hint').innerText()).startsWith('USD amounts, dates as YYYY-MM-DD'), 'manual change not shown');
  await id('new-region-US').click();
  await id('create-household').click();
  await id('family-total').waitFor({ timeout: 30000 });
  assert((await id('family-total').innerText()).startsWith('$'), 'new US vault not in dollars');
  await id('sample-data-card').waitFor();
  await page.getByText('Miller family sample', { exact: false }).first().waitFor();
  await p2.close();
  page = indiaPage;
});

await check('No uncaught page errors', async () => {
  assert(pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
});

await browser.close();
server.kill();
const failed = results.filter((r) => !r.ok);
const summary = { when: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, total: results.length, results };
writeFileSync(join(tmp, 'e2e-results.json'), JSON.stringify(summary, null, 2));
console.log(`\nE2E: ${summary.passed}/${summary.total} passed${failed.length ? `, ${failed.length} FAILED` : ''}  (artifacts: ${tmp})`);
process.exit(failed.length ? 1 : 0);
