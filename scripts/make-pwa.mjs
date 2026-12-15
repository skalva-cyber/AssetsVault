// Turns the exported web build into an installable, offline-capable app (PWA).
// Usage: node scripts/make-pwa.mjs [distDir]   (run after `expo export --platform web`)
// Data never leaves the device in offline mode: it is kept in the browser's storage on that device.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative } from 'path';

const dist = process.argv[2] ?? 'dist';
const app = JSON.parse(readFileSync('app.json', 'utf8')).expo;
const base = (app.experiments?.baseUrl ?? '').replace(/\/$/, ''); // e.g. "/assetsvault" on GitHub Pages
const version = JSON.parse(readFileSync('package.json', 'utf8')).version + '-' + Date.now();

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (!/\.(map|DS_Store)$/.test(f) && f !== 'sw.js') files.push('/' + relative(dist, p).split('\\').join('/'));
  }
})(dist);

writeFileSync(
  join(dist, 'manifest.webmanifest'),
  JSON.stringify(
    {
      name: 'AssetsVault – Family asset vault',
      short_name: 'AssetsVault',
      description: "Every asset your family owns, with the papers that prove it. Tracking only; data stays on this device.",
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#F8F3EB',
      theme_color: '#164A32',
      // On Android, "Share" from Gmail or a bank app can send the statement text straight to the statement agent.
      share_target: { action: `${base}/statements`, method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
      icons: [
        { src: `${base}/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${base}/icon-512.png`, sizes: '512x512', type: 'image/png' },
        { src: `${base}/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  ),
);

const precache = files.map((f) => base + f).concat([`${base}/`]);
writeFileSync(
  join(dist, 'sw.js'),
  `// AssetsVault offline cache (${version}). App files only; your data lives in this device's browser storage.
const CACHE = 'assetsvault-${version}';
// The on-device AI model and the OCR language data are big (about 25 MB and 10 MB) and never change for a given
// address, so they live in their own cache that survives app updates (plan section 2b).
const MODELS = 'assetsvault-models-v1';
const MODEL_FILE = /(\\.onnx|\\.traineddata(\\.gz)?|tokenizer(_config)?\\.json|config\\.json|\\.wasm)(\\?.*)?$/i;
const MODEL_HOST = /(^|\\.)(huggingface\\.co|hf\\.co|cdn\\.jsdelivr\\.net|tessdata\\.projectnaptha\\.com)$/i;
const PRECACHE = ${JSON.stringify(precache)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== MODELS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === 'GET' && url.origin !== location.origin && MODEL_HOST.test(url.hostname) && MODEL_FILE.test(url.pathname)) {
    e.respondWith(caches.open(MODELS).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  // Only the app's own files are cached; the AI server's answers (/api/...) always come fresh.
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('${base}/api/')) return;
  if (req.mode === 'navigate') {
    // Any app page (deep links too) opens the app shell, online or offline.
    e.respondWith(fetch(req).catch(() => caches.match('${base}/index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    const copy = res.clone();
    if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
    return res;
  })));
});
`,
);

let html = readFileSync(join(dist, 'index.html'), 'utf8');
if (!html.includes('manifest.webmanifest')) {
  html = html.replace(
    '</head>',
    `<link rel="manifest" href="${base}/manifest.webmanifest"/>
<meta name="theme-color" content="#164A32"/>
<meta name="apple-mobile-web-app-capable" content="yes"/>
<meta name="mobile-web-app-capable" content="yes"/>
<meta name="apple-mobile-web-app-title" content="AssetsVault"/>
<link rel="apple-touch-icon" href="${base}/apple-touch-icon.png"/>
<meta name="description" content="AssetsVault: every asset your family owns, with the papers that prove it."/>
<script>
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('${base}/sw.js').catch(function () {}); });
}
</script>
</head>`,
  );
}
writeFileSync(join(dist, 'index.html'), html);
writeFileSync(join(dist, '404.html'), html); // GitHub Pages: deep links fall back to the app
console.log(`PWA ready in ${dist}: ${precache.length} files cached for offline use (base "${base || '/'}")`);
