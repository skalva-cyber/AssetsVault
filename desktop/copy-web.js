// Copies the exported web build (../dist) into the desktop app.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'dist');
const dst = path.join(__dirname, 'web');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('Build the web app first: npm run build:web (in the project folder)');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('Copied web build into desktop/web');
