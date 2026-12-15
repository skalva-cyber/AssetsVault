// AssetsVault desktop app: the same tested web app, in its own window.
// Since 2026-12-14 the family's data is kept ON THIS LAPTOP by default (encrypted with a device key that Windows
// protects for this Windows user). Settings > Data > "Upload to web" copies it to the person's web account, creating
// the account the first time. The menu can switch the app to the web account (cloud vault) instead.
const { app, BrowserWindow, protocol, net, shell, Menu, session, ipcMain, safeStorage } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');

// A fixed, private origin (app://assetsvault) so the vault stored in this app survives restarts and updates.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true } }]);

const WEB = path.join(__dirname, 'web');

/**
 * The device key: 32 random bytes made once per Windows user, stored in the app's data folder encrypted with
 * Windows DPAPI (Electron safeStorage), so only this Windows account on this computer can unlock the laptop vault.
 * Returns null if Windows encryption is not available; the app then stores data as before (not encrypted).
 */
function deviceKey() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const file = path.join(app.getPath('userData'), 'device-key.bin');
    if (fs.existsSync(file)) return safeStorage.decryptString(fs.readFileSync(file));
    const key = require('crypto').randomBytes(32).toString('base64');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, safeStorage.encryptString(key), { mode: 0o600 });
    return key;
  } catch (e) {
    console.error('device key', e);
    return null; // never make a new key over an existing one that failed to open
  }
}
const HOME = 'app://assetsvault/';
const SITE = 'https://assetsvault.vercel.app';
// Pages Google sign-in passes through. They load inside the app window; everything else opens in the normal browser.
const SIGN_IN_HOSTS = [/\.supabase\.co$/, /^accounts\.google\.com$/, /^accounts\.youtube\.com$/, /\.google\.com$/, /\.gstatic\.com$/, /\.googleusercontent\.com$/];

function fileFor(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]).replace(/^\/+/, '');
  const candidates = [clean, `${clean}.html`, path.join(clean, 'index.html')];
  for (const c of candidates) {
    const p = path.normalize(path.join(WEB, c));
    if (p.startsWith(WEB) && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return path.join(WEB, 'index.html'); // app routes (/asset/…, /settings) are handled by the app itself
}

/** app://assetsvault/api/* is forwarded to the live site's API (family emails, AI help), sent from here so no cross-site request is needed. */
async function forwardApi(req, url) {
  const headers = new Headers(req.headers);
  headers.delete('origin');
  headers.delete('referer');
  const init = { method: req.method, headers };
  if (req.method !== 'GET' && req.method !== 'HEAD') init.body = Buffer.from(await req.arrayBuffer());
  return net.fetch(`${SITE}${url.pathname}${url.search}`, init);
}

/**
 * app://assetsvault/__sb/<project>.supabase.co/<path> is sent on to that Supabase project from here (web account
 * sign-in, Upload to web). Supabase does not answer cross-site calls from the app:// origin, so the window cannot
 * call it directly. Only *.supabase.co hosts are forwarded. AV_E2E_SUPABASE (tests only) points it at a local stand-in.
 */
async function forwardSupabase(req, url) {
  const m = /^\/__sb\/([a-z0-9-]+\.supabase\.co)(\/.*)?$/i.exec(url.pathname);
  if (!m) return new Response('Not found', { status: 404 });
  const base = process.env.AV_E2E_SUPABASE || `https://${m[1]}`;
  const headers = new Headers(req.headers);
  headers.delete('origin');
  headers.delete('referer');
  const init = { method: req.method, headers, redirect: 'follow' };
  if (req.method !== 'GET' && req.method !== 'HEAD') init.body = Buffer.from(await req.arrayBuffer());
  try {
    return await net.fetch(`${base}${m[2] ?? '/'}${url.search}`, init);
  } catch (e) {
    // Say why, instead of the window's bare "Failed to fetch" (no internet, the web account's address blocked, ...).
    const why = String((e && (e.cause?.code || e.code || e.message)) || e);
    console.error('web account call failed', m[1], why);
    return new Response(JSON.stringify({ msg: `Could not reach the web account from this computer (${why}). Check the internet connection and try again.` }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
}

/** Google sign-in ends on the live site's address with ?code=…; hand that code back to the app instead. */
function signInReturn(url) {
  try {
    const u = new URL(url);
    if (u.origin !== SITE) return null;
    if (!u.searchParams.has('code') && !u.searchParams.has('error') && !u.hash.includes('access_token') && !u.hash.includes('error')) return null;
    return `${HOME}${u.search}${u.hash}`;
  } catch {
    return null;
  }
}

function isSignInPage(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && SIGN_IN_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

function createWindow(start = HOME) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    minHeight: 600,
    title: 'AssetsVault',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#F5EFE4',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  // Links to other sites (bank websites, help pages) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith('app://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  const route = (e, url) => {
    if (url.startsWith('app://') || isSignInPage(url)) return;
    e.preventDefault();
    const back = signInReturn(url);
    if (back) win.loadURL(back);
    else shell.openExternal(url);
  };
  win.webContents.on('will-navigate', route);
  win.webContents.on('will-redirect', route);
  win.loadURL(start);
  return win;
}

function openIn(url) {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) w.loadURL(url);
  else createWindow(url);
}

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(() => {
    ipcMain.handle('av:device-key', (e) => (e.senderFrame && e.senderFrame.url.startsWith('app://assetsvault/') ? deviceKey() : null));
    // Google refuses sign-in from browsers that call themselves embedded, so present as plain Chrome.
    const ua = session.defaultSession.getUserAgent().replace(/\s(Electron|AssetsVault|assetsvault-desktop)\/\S+/gi, '');
    session.defaultSession.setUserAgent(ua);
    protocol.handle('app', (req) => {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/api/')) return forwardApi(req, url);
      if (url.pathname.startsWith('/__sb/')) return forwardSupabase(req, url);
      return net.fetch(pathToFileURL(fileFor(url.pathname)).toString());
    });
    const isMac = process.platform === 'darwin';
    const vaultItems = [
      { label: 'Upload to web…', click: () => openIn(`${HOME}settings?tab=data&upload=1`) },
      { type: 'separator' },
      { label: 'Keep data on this laptop', click: () => openIn(`${HOME}?storage=laptop`) },
      { label: 'Use my web account instead', click: () => openIn(`${HOME}?storage=web`) },
      { label: 'Open the web app in your browser', click: () => shell.openExternal(`${SITE}/`) },
      { type: 'separator' },
      { role: 'reload' }, { role: 'togglefullscreen' },
      // On a Mac, Quit lives in the app menu (Cmd+Q); elsewhere it ends this menu.
      ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }]),
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      // macOS: the first menu is always the app menu: About AssetsVault, Hide (Cmd+H), Hide Others, Quit (Cmd+Q).
      ...(isMac ? [{ role: 'appMenu' }] : []),
      { label: isMac ? 'Vault' : 'AssetsVault', submenu: vaultItems },
      // One click to the web portal in the normal browser. A Mac menu bar item needs a submenu to be clickable.
      isMac
        ? { label: 'Web', submenu: [{ label: 'Open web app', click: () => shell.openExternal(`${SITE}/`) }] }
        : { label: 'Open web app', click: () => shell.openExternal(`${SITE}/`) },
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
      ...(isMac ? [{ role: 'windowMenu' }] : []),
    ]));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
