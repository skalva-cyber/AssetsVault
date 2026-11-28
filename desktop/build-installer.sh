#!/usr/bin/env bash
# Builds release/AssetsVault-Setup-<version>.exe from any OS (needs Node and makensis; no Windows or Wine).
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(node -p "require('./package.json').version")
(cd .. && npm run build:web)
npm run copy-web
npx electron-builder --win dir --x64
makensis -V2 -DVERSION="$VERSION" installer.nsi
ls -lh "release/AssetsVault-Setup-$VERSION.exe"
