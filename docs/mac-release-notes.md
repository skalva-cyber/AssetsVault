# AssetsVault for Mac (unsigned): release notes

**AssetsVault-&lt;version&gt;-mac-universal.dmg** runs natively on Apple Silicon (M1 to M4) and Intel Macs, macOS 11 or later.

## Before you open it: Apple's warning

This build is **not signed with an Apple Developer ID and not notarized** by Apple. The first time you open it, macOS says
**"Apple could not verify 'AssetsVault' is free of malware"** (older macOS: "cannot be opened because the developer cannot be verified").
That is expected. To open it once, and from then on normally:

1. Open the .dmg and drag **AssetsVault** to **Applications**.
2. Double-click AssetsVault in Applications. When the warning appears, click **Done** (or **Cancel**).
3. Open **System Settings > Privacy & Security**, scroll down to the message about AssetsVault, and click **Open Anyway**.
4. Enter your Mac password if asked, then click **Open**.

## What it does

The same app as the Windows version: the family vault is kept on this Mac (encrypted with a key held in the macOS Keychain),
with **Upload to web** to copy it to https://assetsvault.vercel.app. Menus: AssetsVault (About, Hide Cmd+H, Quit Cmd+Q), Vault, Web, Edit, View, Window.

## Signed builds later

Removing the warning needs a paid Apple Developer Program membership ($99 a year), a Developer ID Application certificate,
and notarization. None of these are used yet.
