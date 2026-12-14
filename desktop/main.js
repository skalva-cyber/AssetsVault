// AssetsVault desktop app: the same tested web app, in its own window. Since 2026-11-30 it uses the same
// cloud vault as the website and the phone (sign in with an emailed code or Google), so data matches everywhere.
// Data saved in the app before the move to the cloud opens from the menu: AssetsVault > Open data saved on this computer.
const { app, BrowserWindow, protocol, net, shell, Menu, session } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');

// A fixed, private origin (app://assetsvault) so the vault stored in this app survives restarts and updates.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true } }]);

const WEB = path.join(__dirname, 'web');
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
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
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
    // Google refuses sign-in from browsers that call themselves embedded, so present as plain Chrome.
    const ua = session.defaultSession.getUserAgent().replace(/\s(Electron|AssetsVault|assetsvault-desktop)\/\S+/gi, '');
    session.defaultSession.setUserAgent(ua);
    protocol.handle('app', (req) => {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/api/')) return forwardApi(req, url);
      return net.fetch(pathToFileURL(fileFor(url.pathname)).toString());
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'AssetsVault', submenu: [
        { label: 'Open cloud vault (sign in)', click: () => openIn(HOME) },
        { label: 'Open data saved on this computer (before the cloud)', click: () => openIn(`${HOME}?local=1`) },
        { label: 'Open the web app in your browser', click: () => shell.openExternal(`${SITE}/`) },
        { type: 'separator' },
        { role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'quit' },
      ] },
      // One click to the same vault in the web browser (useful for sharing a link or printing).
      { label: 'Open web app', click: () => shell.openExternal(`${SITE}/`) },
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
    ]));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
