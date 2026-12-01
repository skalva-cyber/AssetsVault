// Family scenarios: a brand-new vault for a family of 1, 2 and 3 members, created from scratch through the
// real sign-up flow, then every feature exercised with sample data, like a user would.
// Usage: npm run build:web && node e2e/families.mjs
import { execFileSync, spawn } from 'child_process';
import { mkdtempSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const PORT = 8600 + Math.floor(Math.random() * 300);
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), 'av-families-'));
const server = spawn(process.execPath, [join(here, 'serve.mjs'), join(here, '..', 'dist'), String(PORT)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));

const FAMILIES = [
  {
    label: 'Family of 1 (an individual)',
    family: 'Meena (individual)',
    members: [{ name: 'Meena Iyer', relation: 'Self', email: 'meena.iyer@example.com', admin: true }],
  },
  {
    label: 'Family of 2 (a couple)',
    family: 'Sharma family',
    members: [
      { name: 'Vikram Sharma', relation: 'Husband', email: 'vikram@example.com', admin: true },
      { name: 'Neha', relation: 'Wife', email: 'neha@example.com', role: 'adult' },
    ],
  },
  {
    label: 'Family of 3 (couple + a minor child)',
    family: 'Reddy family',
    members: [
      { name: 'Suresh Reddy', relation: 'Husband', email: 'suresh@example.com', admin: true },
      { name: 'Kavya', relation: 'Wife', email: 'kavya@example.com', role: 'adult' },
      { name: 'Aarav', relation: 'Son', email: '', role: 'minor', dob: '14-06-2015' },
    ],
  },
];

const all = [];
const money = (s) => Number(String(s).replace(/[^0-9-]/g, ''));
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};
const browser = await chromium.launch();

for (const F of FAMILIES) {
  console.log(`\n=== ${F.label} ===`);
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true });
  await ctx.route('**/api/ai', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false, provider: null, model: null }) }));
  await ctx.route('https://cdn.jsdelivr.net/npm/@huggingface/**', (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const id = (x) => page.getByTestId(x);
  const vis = (loc) => loc.filter({ visible: true }).first();
  const results = [];
  const check = async (name, fn) => {
    const t0 = Date.now();
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`  ✓ ${name} (${Date.now() - t0} ms)`);
    } catch (e) {
      const msg = e.message.split('\n')[0];
      results.push({ name, ok: false, error: msg });
      console.log(`  ✗ ${name}: ${msg} [at ${page.url()}]`);
      await page.screenshot({ path: join(tmp, `${F.members.length}-fail-${results.length}.png`) }).catch(() => {});
    }
  };
  const nav = async (p) => {
    await page.goto(BASE + p);
    await page.waitForFunction(() => document.querySelector('[role="heading"]'), null, { timeout: 20000 });
  };
  const home = async () => {
    await nav('/');
    await id('family-total').waitFor({ timeout: 20000 });
  };
  const total = async () => money(await vis(id('family-total')).innerText());
  const confirmOk = () => id('confirm-ok').click();
  const download = async (trigger) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), (async () => { await trigger(); await confirmOk(); })()]);
    const p = join(tmp, `${F.members.length}-${dl.suggestedFilename()}`);
    await dl.saveAs(p);
    return p;
  };
  const mailItems = async () => {
    await nav('/mailbox');
    await id('flush-emails').click();
    await page.waitForTimeout(500);
    return page.getByTestId('mail-item').allInnerTexts();
  };
  const admin = F.members[0];
  const first = admin.name.split(' ')[0];
  const others = F.members.slice(1);
  let expected = 0; // family total the app should show

  /** Adds an asset through the form. owner: member name (defaults to the signed-in admin). */
  const addAsset = async ({ cat, title, value, fields = {}, owner, counts = true }) => {
    await nav('/asset/new');
    await id(`cat-${cat}`).click();
    await id('asset-title').fill(title);
    if (value != null) await id('asset-value').fill(String(value));
    for (const [k, v] of Object.entries(fields)) await id(`field-${k}`).fill(v);
    if (owner && owner !== admin.name) await vis(id('owner').getByText(owner, { exact: true })).click();
    await id('save-asset').click();
    await id('asset-heading').waitFor({ timeout: 15000 });
    if (counts && value) expected += value;
  };

  await check('Sign up with an emailed 6-digit code and create a new vault', async () => {
    await page.goto(BASE + '/');
    await id('landing-create').click({ timeout: 20000 });
    await id('email-input').fill(admin.email);
    await id('send-code').click();
    const code = (await id('dev-code').innerText()).replace(/\D/g, '');
    assert(code.length === 6, 'no code');
    await id('code-input').fill(code);
    await id('verify-code').click();
    await id('your-name').fill(admin.name);
    await id(`your-relation-${admin.relation}`).click();
    await id('family-name').fill(F.family);
    await id('create-household').click();
    await id('family-total').waitFor({ timeout: 20000 });
    assert((await total()) === 0, 'new vault not empty');
  });

  for (const m of others) {
    await check(`Add member ${m.name} (${m.relation}, ${m.role}) and their tab appears`, async () => {
      await home();
      await id('add-member-tab').click();
      await id('member-name').fill(m.name);
      const rel = id(`relation-${m.relation}`);
      if (await rel.count()) await rel.click();
      await id(`role-${m.role}`).click();
      if (m.email) await id('member-email').fill(m.email);
      await id('save-member').click();
      await id(`tab-${m.name.replace(/\s/g, '')}`).waitFor({ timeout: 10000 });
    });
  }

  await check('Add 10 assets across categories (land, bank, demat, jewellery, watch, locker, cash, vehicle, loan, insurance)', async () => {
    const o2 = others[0]?.name;
    await addAsset({ cat: 'land', title: 'Plot in Kompally', value: 4500000, fields: { village: 'Kompally', district: 'Medchal' } });
    await addAsset({ cat: 'bank', title: 'SBI savings', value: 325000, fields: { bank: 'State Bank of India' } });
    await addAsset({ cat: 'demat', title: 'Zerodha demat', value: 860000, fields: { broker: 'Zerodha' }, owner: o2 });
    await addAsset({ cat: 'jewelry', title: 'Gold necklace', value: 420000, owner: o2 });
    await addAsset({ cat: 'watch', title: 'Titan watch', value: 45000, fields: { brand: 'Titan' } });
    await addAsset({ cat: 'locker', title: 'HDFC locker 112', value: null, fields: { bank: 'HDFC Bank' } });
    await addAsset({ cat: 'cash', title: 'Cash at home', value: 60000, fields: { location: 'Bedroom almirah' } });
    await addAsset({ cat: 'vehicle', title: 'Honda City', value: 750000, fields: { makeModel: 'Honda City VX' } });
    await addAsset({ cat: 'loan_individual', title: 'Loan to Ramesh', value: null, fields: { borrower: 'Ramesh K', principal: '200000' } });
    expected += 200000; // outstanding = amount lent (no repayments yet)
    await addAsset({ cat: 'life_insurance', title: 'LIC Jeevan Anand', value: null, fields: { insurer: 'LIC', sumAssured: '2500000' }, counts: false });
  });

  await check('Family total = sum of assets (insurance cover shown but not counted)', async () => {
    await home();
    const t = await total();
    assert(t === expected, `family total ${t}, expected ${expected}`);
  });

  if (others.length) {
    await check('Joint asset 50/50 is counted once', async () => {
      await nav('/asset/new');
      await id('cat-apartment').click();
      await id('asset-title').fill('Joint flat, Gachibowli');
      await id('asset-value').fill('6000000');
      await id('joint-toggle').click();
      await id(`pct-${admin.name}`).fill('50');
      await id(`co-${others[0].name}`).click();
      await id(`pct-${others[0].name}`).fill('50');
      await id('save-asset').click();
      await id('asset-heading').waitFor({ timeout: 15000 });
      expected += 6000000;
      await home();
      assert((await total()) === expected, `total ${await total()} expected ${expected}`);
    });
  }

  await check('Member tabs add up to the family total', async () => {
    await home();
    if (!F.members.length) return;
    let sum = 0;
    for (const m of F.members) {
      await id(`tab-${m.name.replace(/\s/g, '')}`).click();
      sum += money(await vis(id('member-total')).innerText());
    }
    assert(Math.abs(sum - expected) <= 1, `members sum ${sum}, family ${expected}`);
    await id('tab-Family').click();
  });

  await check('Upload a document to an asset, open it, and it is stored encrypted', async () => {
    await nav('/search');
    await id('search-input').fill('Plot in Kompally');
    await id('search-asset-Plot in Kompally').click();
    await id('add-doc-asset').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), id('pick-files').click()]);
    await chooser.setFiles({ name: 'sale-deed.txt', mimeType: 'text/plain', buffer: Buffer.from('SALE DEED Kompally plot 2019') });
    await id('picked-file').waitFor();
    await id('doc-title').fill('sale-deed');
    await id('doc-number').fill('SD-4471/2019');
    await id('save-doc').click();
    await id('doc-sale-deed').waitFor({ timeout: 15000 });
    await id('doc-sale-deed').click();
    assert((await id('doc-text').innerText({ timeout: 15000 })).includes('SALE DEED Kompally'), 'document text');
    const plain = await page.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open('familyvault-blobs');
          r.onsuccess = () => {
            const q = r.result.transaction('blobs').objectStore('blobs').getAll();
            q.onsuccess = () => res(q.result.some((b) => new TextDecoder('latin1').decode(b).includes('SALE DEED')));
          };
        }),
    );
    assert(plain === false, 'plaintext found at rest');
  });

  await check('Driving licence and passport saved for the admin (number masked)', async () => {
    await home();
    await id(`tab-${admin.name.replace(/\s/g, '')}`).click();
    await vis(id('member-card')).click();
    await id('add-driving_licence').click();
    await id('driving_licence-number').fill('TS0920190012345');
    await id('driving_licence-expiry').fill('01-06-2039');
    await id('driving_licence-save').click();
    await id('identity-driving_licence').getByText(/Expires 01-06-2039/).waitFor();
    await id('add-passport').click();
    await id('passport-number').fill('Z1234567');
    await id('passport-expiry').fill('10-03-2031');
    await id('passport-save').click();
    await id('identity-passport').getByText(/Expires 10-03-2031/).waitFor();
    assert((await page.getByText('TS0920190012345').count()) === 0, 'full licence number shown');
  });

  await check('Edit an asset value; the change email goes to every member with an email', async () => {
    await nav('/search');
    await id('search-input').fill('SBI savings');
    await id('search-asset-SBI savings').click();
    await id('edit-asset').click();
    await id('asset-value').fill('350000');
    await id('save-asset').click();
    await id('asset-value-display').filter({ hasText: '3,50,000' }).waitFor();
    expected += 25000;
    const mails = await mailItems();
    const m = mails.find((x) => x.includes('SBI savings'));
    assert(m, 'no email about the edit');
    for (const mem of F.members) if (mem.email) assert(m.includes(mem.email), `${mem.email} not emailed`);
  });

  await check('Delete an asset, find it in Recently deleted, restore it', async () => {
    await nav('/search');
    await id('search-input').fill('Titan watch');
    await id('search-asset-Titan watch').click();
    await id('delete-asset').click();
    await confirmOk();
    await page.waitForURL((u) => !u.pathname.startsWith('/asset/'), { timeout: 10000 });
    await home();
    assert((await total()) === expected - 45000, 'total after delete');
    await nav('/bin');
    await id('restore-Titan watch').click();
    await page.waitForTimeout(400);
    await home();
    assert((await total()) === expected, 'total after restore');
  });

  await check('Quick add: one sentence fills the form', async () => {
    await nav('/asset/new');
    await id('quick-line').fill(`Gold bangles 30 grams worth 2 lakh for ${first}`);
    await id('quick-go').click();
    await id('prefill-note').waitFor();
    assert((await id('asset-value').inputValue()) === '200000', 'value not filled');
    await id('save-asset').click();
    await id('asset-heading').waitFor({ timeout: 15000 });
    expected += 200000;
  });

  await check('Custom category (e.g. unsold plots) can be created and used', async () => {
    await nav('/categories');
    await id('cat-name').fill('Unsold plots');
    await id('field-name').fill('Site');
    await id('add-field').click();
    await id('create-category').click();
    await page.waitForTimeout(500);
    await nav('/asset/new');
    const tile = page.locator('[data-testid^="cat-"]').filter({ hasText: 'Unsold plots' }).first();
    await tile.click();
    await id('asset-title').fill('Plot 14, Shadnagar layout');
    await id('asset-value').fill('1500000');
    await id('save-asset').click();
    await id('asset-heading').waitFor({ timeout: 15000 });
    expected += 1500000;
    await home();
    assert((await total()) === expected, `total ${await total()} expected ${expected}`);
  });

  await check('Bank and loan forms keep Nominee but have no Purchased/Inherited/Gifted', async () => {
    for (const cat of ['bank', 'loan_individual', 'loan_company']) {
      await nav('/asset/new');
      await id(`cat-${cat}`).click();
      await id('asset-nominee').waitFor();
      assert((await id('acq').count()) === 0, `${cat} still shows acquisition chips`);
      assert((await page.getByText('Acquisition value').count()) === 0, `${cat} still shows acquisition value`);
    }
    await nav('/asset/new');
    await id('cat-land').click();
    await id('acq').first().waitFor();
  });

  await check('Custom category can be deleted with the bin icon once empty', async () => {
    await nav('/categories');
    await id('cat-name').fill('Temp category');
    await id('create-category').click();
    await id('delete-cat-Temp category').waitFor();
    page.once('dialog', (d) => d.accept());
    await id('delete-cat-Temp category').click();
    const ok = page.getByRole('button', { name: /^Delete$/ });
    if (await ok.count()) await ok.last().click();
    await id('delete-cat-Temp category').waitFor({ state: 'detached', timeout: 5000 });
  });

  await check('Search finds assets and document numbers', async () => {
    await nav('/search');
    await id('search-input').fill('SD-4471');
    await id('search-doc-sale-deed').waitFor();
    await id('search-input').fill('Honda');
    await id('search-asset-Honda City').waitFor();
  });

  await check('Reminders, documents checklist, activity log and reports open', async () => {
    await nav('/reminders');
    await page.getByText(/Passport|Driving licence|expires|No reminders/i).first().waitFor();
    await nav('/checklist');
    await page.getByText(/items have all key documents/).waitFor();
    await nav('/activity');
    await page.getByText(/SBI savings/).first().waitFor();
    await nav('/reports');
    await id('run-quarterly').click();
    await page.getByText(/^\d{4}-Q\d$/).first().waitFor({ timeout: 15000 });
  });

  await check('Exports: PDF, Excel, CSV, ZIP of documents, encrypted backup', async () => {
    await nav('/exports');
    const pdf = await download(() => id('export-pdf').click());
    assert(execFileSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' }).includes('Plot in Kompally'), 'pdf content');
    const xlsx = await download(() => id('export-xlsx').click());
    const sheets = JSON.parse(execFileSync('python3', ['-c', 'import json,sys,openpyxl;print(json.dumps(openpyxl.load_workbook(sys.argv[1]).sheetnames))', xlsx], { encoding: 'utf8' }));
    assert(sheets.includes('Summary') && sheets.includes('Lands'), `sheets ${sheets}`);
    const csv = await download(() => id('export-csv').click());
    assert(execFileSync('cat', [csv], { encoding: 'utf8' }).includes('Honda City'), 'csv content');
    const zip = await download(() => id('export-zip').click());
    assert(execFileSync('unzip', ['-t', zip], { encoding: 'utf8' }).includes('No errors detected'), 'zip');
    await id('backup-pass').fill('family backup 2026');
    const json = await download(() => id('export-json').click());
    assert(!execFileSync('cat', [json], { encoding: 'utf8' }).includes('Plot in Kompally'), 'backup not encrypted');
  });

  if (others.length) {
    await check(`Head of household transfers all of ${others[0].name}'s assets to ${first}`, async () => {
      await home();
      const fam = await total();
      await id(`tab-${others[0].name.replace(/\s/g, '')}`).click();
      await vis(id('member-card')).click();
      await vis(id('transfer-all-to').getByText(admin.name, { exact: true })).click();
      await vis(id('transfer-all')).click();
      await confirmOk();
      await vis(page.getByText(/assets transferred to/)).waitFor({ timeout: 10000 });
      await home();
      assert((await total()) === fam, 'family total changed by transfer');
      await id(`tab-${others[0].name.replace(/\s/g, '')}`).click();
      assert(money(await vis(id('member-total')).innerText()) === 0, 'member still owns assets');
    });
  }

  if (F.members.some((m) => m.role === 'minor')) {
    await check('Minor has no login and gets no emails; guardians do', async () => {
      const mails = await mailItems();
      assert(mails.length > 0, 'no emails');
      assert(!mails.some((x) => /aarav@/i.test(x)), 'minor was emailed');
    });
  }

  await check('Statement agent runs (sample inbox) without errors', async () => {
    await nav('/statements');
    await id('run-statement-agent').click();
    await page.getByText(/Read \d+ new emails|No new statement emails/).first().waitFor({ timeout: 20000 });
  });

  await check('Nominee hand-over saves and makes a sealed pack', async () => {
    await nav('/handover');
    await id('nominee-name').fill('Family lawyer');
    await id('nominee-email').fill('lawyer@example.com');
    await id('nominee-add').click();
    await id('inactive-days-90').click();
    await id('handover-save').click();
    await id('pack-pass').fill('sealed pack phrase');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), id('pack-make').click()]);
    const p = join(tmp, `${F.members.length}-pack.html`);
    await dl.saveAs(p);
    assert(!execFileSync('cat', [p], { encoding: 'utf8' }).includes('Plot in Kompally'), 'pack not sealed');
  });

  await check('Language (Telugu) and currency (USD) switch, then back', async () => {
    const inr = (await home(), await total());
    await nav('/settings');
    await id('language-te').click();
    await vis(id('settings-tab-household')).click();
    await vis(id('base-currency').getByText('$ USD', { exact: true })).click();
    await home();
    const usd = await vis(id('family-total')).innerText();
    assert(usd.startsWith('$') && Math.abs(money(usd) - inr / 84) < 2, `USD total ${usd}`);
    await nav('/settings');
    await vis(id('settings-tab-household')).click();
    await vis(id('base-currency').getByText('₹ INR', { exact: true })).click();
    await vis(id('settings-tab-you')).click();
    await id('language-en').click();
    await home();
    assert(Math.abs((await total()) - inr) <= 1, 'INR total changed');
  });

  await check('Simple mode on and off', async () => {
    await nav('/settings');
    await id('simple-mode').click();
    await home();
    await id('simple-say').waitFor();
    await nav('/settings');
    await id('simple-mode').click();
    await home();
    await id('go-reminders').waitFor();
  });

  await check('No sideways scrolling on a 360 px phone', async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const p of ['/', '/asset/new', '/settings', '/exports']) {
      await nav(p);
      await page.waitForTimeout(300);
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      assert(sw <= iw + 1, `${p} scrolls sideways`);
    }
    await page.setViewportSize({ width: 412, height: 915 });
  });

  await check('Log out and sign back in with a new code; same vault and total', async () => {
    await home();
    const t = await total();
    await id('log-out').click();
    await id('landing-signin').click({ timeout: 20000 });
    await id('email-input').fill(admin.email);
    await id('send-code').click();
    const code = (await id('dev-code').innerText()).replace(/\D/g, '');
    await id('code-input').fill(code);
    await id('verify-code').click();
    await id('family-total').waitFor({ timeout: 20000 });
    assert((await total()) === t, 'different total after sign-in');
  });

  await check('No uncaught page errors', async () => {
    assert(errors.length === 0, errors.slice(0, 3).join(' | '));
  });

  all.push({ label: F.label, members: F.members.length, finalTotal: expected, results });
  await ctx.close();
}

await browser.close();
server.kill();
writeFileSync(join(tmp, 'families.json'), JSON.stringify(all, null, 2));
let failed = 0;
for (const f of all) {
  const bad = f.results.filter((r) => !r.ok);
  failed += bad.length;
  console.log(`\n${f.label}: ${f.results.length - bad.length}/${f.results.length} passed`);
  for (const b of bad) console.log(`   ✗ ${b.name}: ${b.error}`);
}
console.log(`\nArtifacts: ${tmp}`);
process.exit(failed ? 1 : 0);
