// Writes public/share.html (the viewer for secure share links) from src/core/share.ts, so both stay identical.
import { readFileSync, writeFileSync } from 'fs';
const src = readFileSync(new URL('../src/core/share.ts', import.meta.url), 'utf8');
const grab = (name) => {
  const m = src.match(new RegExp(`export const ${name} = \`([\\s\\S]*?)\`;`));
  return m[1].replace(/\\\\/g, '\\');
};
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Shared from AssetsVault</title>
<style>${grab('SHARE_CSS')}</style></head><body><main><h1>Shared from AssetsVault</h1><div id="app"></div></main>
<script id="sealed" type="application/json"></script><script>${grab('SHARE_JS')}</script></body></html>
`;
writeFileSync(new URL('../public/share.html', import.meta.url), html);
console.log('public/share.html written');
