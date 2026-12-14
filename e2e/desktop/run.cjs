// Drives the real desktop app (Electron) in laptop mode: demo family, encrypted storage, Upload to web screen,
// Download everything, restart, switching to the web account, and the upgrade from unencrypted laptop data.
// Needs: cd desktop && npm ci && npm run copy-web (after npm run build:web with the live site's public Supabase settings).
// Run: xvfb-run -a node e2e/desktop/run.cjs [runNumber]
const { _electron } = require('playwright');
const path = require('path');
const fs = require('fs');
const DESK = path.join(__dirname, '..', '..', 'desktop');
const ENTRY = __dirname;
const run = Number(process.argv[2] || 1);
(async () => {
  // A local stand-in for the Supabase project. It sends no cross-site (CORS) headers, like Supabase for the app://
  // origin, so a call only reaches it through the app's own forwarding (app://assetsvault/__sb/...).
  const http = require('http');
  const seen = [];
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, apikey: req.headers.apikey, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(req.url.startsWith('/auth/v1/settings') ? '{"external":{"google":false}}' : '{}');
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.AV_E2E_SUPABASE = `http://127.0.0.1:${fake.address().port}`;
  const userData = fs.mkdtempSync('/tmp/av-desk-');
  const launch = (dpapi = true) => _electron.launch({ executablePath: path.join(DESK, 'node_modules/electron/dist/electron'), args: [ENTRY, '--no-sandbox', `--user-data-dir=${userData}`], env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1', AV_NO_DPAPI: dpapi ? '0' : '1' } });
  let app = await launch();
  let page = await app.firstWindow();
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ': ' + e.message.split('\n')[0]]); } };
  const id = (t) => page.getByTestId(t).first();
  await page.waitForLoadState('domcontentloaded');
  await check('opens on app://assetsvault', async () => { if (!page.url().startsWith('app://assetsvault')) throw new Error(page.url()); });
  await check('device key is available (Windows-protected key; on Linux the test keyring)', async () => {
    const k = await page.evaluate(() => window.avDesktop.deviceKey());
    if (!k || Buffer.from(k, 'base64').length !== 32) throw new Error('no key: ' + k);
  });
  await check('demo family opens in laptop mode', async () => {
    await page.getByText('Try the demo family').first().click({ timeout: 20000 });
    await id('nav-settings').waitFor({ timeout: 30000 });
  });
  await check('laptop vault is encrypted in storage (no family names in plain text)', async () => {
    await page.waitForTimeout(1500);
    const dump = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^(fv\.|secure\.|av\.)/.test(k)).map((k) => [k, localStorage.getItem(k)]));
    const vault = dump.find(([k]) => k === 'fv.localcloud.v1');
    if (!vault) throw new Error('no vault saved');
    for (const [k, v] of dump) if (!v.startsWith('avenc1:')) throw new Error(`${k} is not encrypted`);
    if (JSON.stringify(dump).includes('Paddy field')) throw new Error('plain text found');
  });
  await check('upload icon on the home screen opens Settings > Data with the Upload to web card', async () => {
    await id('nav-upload').click();
    await id('web-upload').waitFor({ timeout: 15000 });
    const t = await id('web-upload').innerText();
    if (!/Your family is kept on this laptop/.test(t) || !/encrypted with a key that only your Windows account/.test(t)) throw new Error(t.slice(0, 200));
    const email = await id('upload-email').inputValue();
    if (email !== 'ravi@example.com') throw new Error('designated email ' + email);
  });
  await check('a non-admin address is refused before any code is sent', async () => {
    await id('upload-email').fill('arjun@example.com');
    await id('upload-start').click();
    await page.getByText(/Use the email of a family admin/).first().waitFor({ timeout: 10000 });
    await id('upload-email').fill('ravi@example.com');
  });
  await check('Upload to web reaches the web account through the app (code requested, code box shown)', async () => {
    await id('upload-start').click();
    await id('upload-code').waitFor({ timeout: 15000 });
    const otp = seen.find((r) => r.method === 'POST' && r.url.startsWith('/auth/v1/otp'));
    if (!otp) throw new Error('no code request reached the web account: ' + JSON.stringify(seen.map((r) => r.url)));
    if (!otp.apikey || !/ravi@example\.com/.test(otp.body)) throw new Error('code request incomplete');
  });
  await check('the app forwards only Supabase addresses', async () => {
    const st = await page.evaluate(async () => (await fetch('app://assetsvault/__sb/example.com/x')).status);
    if (st !== 404) throw new Error('status ' + st);
  });
  await check('Settings > Data has Download everything (Excel)', async () => { await id('settings-export-everything').waitFor({ timeout: 5000 }); });
  await check('data is still there after the app restarts (sealed vault re-opens)', async () => {
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await page.getByTestId('nav-settings').first().waitFor({ timeout: 30000 });
    await page.getByText('Paddy field, Tenali').first().waitFor({ timeout: 15000 }).catch(async () => { await page.getByTestId('tab-Ravi').first().click(); await page.getByText('Paddy field, Tenali').first().waitFor({ timeout: 15000 }); });
  });
  await check('menu switch to the web account opens the web sign-in, and back to the laptop vault', async () => {
    await page.goto('app://assetsvault/?storage=web');
    await page.getByTestId('storage-choice').first().waitFor({ timeout: 30000 }).catch(async () => { await page.getByText(/Sign in|Get started|Start/).first().click(); await page.getByTestId('storage-choice').first().waitFor({ timeout: 15000 }); });
    const t = await page.getByTestId('storage-choice').first().innerText();
    if (!/Using your web account/.test(t)) throw new Error(t);
    await page.goto('app://assetsvault/?storage=laptop');
    await page.getByTestId('nav-settings').first().waitFor({ timeout: 30000 });
  });
  await page.screenshot({ path: `/tmp/av-desktop-run${run}.png` });
  fake.close();
  await app.close();

  // Upgrade: data saved before encryption existed (no device key) is sealed on the next start, and still opens.
  const userData2 = fs.mkdtempSync('/tmp/av-desk-');
  const launch2 = (dpapi) => _electron.launch({ executablePath: path.join(DESK, 'node_modules/electron/dist/electron'), args: [ENTRY, '--no-sandbox', `--user-data-dir=${userData2}`], env: { ...process.env, AV_NO_DPAPI: dpapi ? '0' : '1' } });
  app = await launch2(false);
  page = await app.firstWindow();
  await check('upgrade: older unencrypted laptop data is sealed on the next start and still opens', async () => {
    await page.getByText('Try the demo family').first().click({ timeout: 20000 });
    await page.getByTestId('nav-settings').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    const plain = await page.evaluate(() => localStorage.getItem('fv.localcloud.v1'));
    if (!plain || plain.startsWith('avenc1:')) throw new Error('expected plain data before the upgrade');
    await app.close();
    app = await launch2(true);
    page = await app.firstWindow();
    await page.getByTestId('nav-settings').first().waitFor({ timeout: 30000 });
    const after = await page.evaluate(() => Object.keys(localStorage).filter((k) => /^(fv\.|secure\.)/.test(k)).map((k) => localStorage.getItem(k)));
    if (!after.length || after.some((v) => !v.startsWith('avenc1:'))) throw new Error('not all sealed after upgrade');
  });
  await check('installed before laptop mode and signed in to the web account: keeps using the web account', async () => {
    const userData3 = fs.mkdtempSync('/tmp/av-desk-');
    await app.close();
    app = await _electron.launch({ executablePath: path.join(DESK, 'node_modules/electron/dist/electron'), args: [ENTRY, '--no-sandbox', `--user-data-dir=${userData3}`], env: { ...process.env } });
    page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('sb-wajgowyatryljzosdgts-auth-token', '{}'); });
    await page.reload();
    await page.waitForTimeout(2500);
    const pref = await page.evaluate(() => localStorage.getItem('av.storage.v1'));
    if (!pref) throw new Error('no storage choice saved');
    const t = await page.evaluate(() => document.body.innerText);
    if (/Try the demo family/.test(t)) throw new Error('opened the laptop vault instead of the web account');
  });
  await app.close();
  for (const [s, n] of results) console.log(`${s === 'PASS' ? '✓' : '✗'} ${n}`);
  const f = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`DESKTOP run ${run}: ${results.length - f}/${results.length} passed`);
  process.exit(f ? 1 : 0);
})();
