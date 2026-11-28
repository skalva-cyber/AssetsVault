# AssetsVault – Personal Finance Manager (Hacktheon)

A secure family vault to **track and document** every asset of a household, with full copies of all
related documents. Tracking only: no trading, payments or money movement. No medical data.

Built with **Expo (React Native + TypeScript)** for Android, iOS and web, and **Supabase**
(Postgres + Row Level Security, Auth, Storage, Edge Functions, cron) for the cloud.

> Name ideas: **AssetsVault** (used here), **Nidhi Vault** (nidhi = treasure), **Parivar Ledger**.

## Project files in this repository

Besides the app source, this repository holds everything produced for the Hacktheon submission.

| Folder / file | What it is |
| --- | --- |
| `docs/rebuild-prompt.md` | One prompt that recreates the whole app with a coding assistant |
| `docs/lovable-prompts.md` | Four prompts to rebuild the app in Lovable |
| `docs/publish-and-loom-guide.md` | How to publish (GitHub + Vercel, or Lovable) and a 5-minute Loom script |
| `docs/test-summary.md` | Latest result of the 5-run test suite |
| `presentations/AssetsVault-mobile-deck.pptx` (+ `.pdf`) | 16-slide deck with phone screenshots |
| `presentations/AssetsVault-desktop-deck.pptx` (+ `.pdf`) | 18-slide deck for the desktop version |
| `media/AssetsVault-walkthrough.mp4` | 2-minute captioned walkthrough video |
| `media/screenshots/mobile/`, `media/screenshots/desktop/` | Screenshots of every screen (phone 400×860, desktop 1440×900) |

Live preview: https://claude.ai/artifact/SER2ghm5csmh3GYLdba2Bd

## What's inside

| Area | Where |
| --- | --- |
| Business rules (framework-free, fully tested) | `src/core/` – `service.ts`, `quarterly.ts`, `exports.ts`, `crypto.ts`, `categories.ts` |
| Offline backend that emulates Supabase (OTP auth, RLS, private storage, signed URLs) | `src/core/backend.ts` |
| Supabase backend adapter | `src/backend/supabase.ts` |
| Screens (Expo Router) | `src/app/` |
| Database schema + RLS, cron | `supabase/migrations/` |
| Edge Functions (Resend email, quarterly cron) | `supabase/functions/` |
| Tests | `tests/` (Jest), `supabase/tests/` (RLS on real Postgres), `e2e/` (browser) |

### Features
- **Tabs**: one per family member + "Family (consolidated)". Adding a member creates their tab at once. Swipe or tap to switch.
- **17 built-in categories** (lands, apartments, houses, agricultural lands, demat, bank, loans to individuals / companies, jewellery, **diamonds** (carat, cut, colour, clarity, GIA / IGI certificate), watches, lockers, cash, vehicles, term / accidental / life insurance) + **custom categories with custom fields**. Categories are configuration (`src/core/categories.ts`).
- **Document vault on every asset and identity record**: unlimited PDFs / images / camera scans (crop), multi-page scan → one PDF, document type per category, number, issue / expiry dates, notes. 25 MB per file. **Encrypted on the device with AES-256-GCM** before upload; the server only stores ciphertext; downloads go through 60-second signed URLs. "Missing documents" badges and a Document Checklist screen.
- **Joint ownership** with % (must total 100%); joint assets counted once in the family total. Reassign between members.
- **Driving licence and passport** per member (+ copies), masked numbers, expiry reminders emailed at 6, 3 and 1 month.
- **Emails**: every add / update / delete of an asset, document, identity or member emails **all members** (minors via their guardians). One person's edits are grouped: an email goes out once that person has made **no further edits for 45 seconds** (so always within 1 minute of the last change), and a batch never waits more than 10 minutes. Emails never contain full account / ID numbers or document images. Failed sends retry 3 times, then show to admins. Delete alerts and the quarterly summary cannot be turned off.
- **Quarterly summary** on 1 Jan / Apr / Jul / Oct at 09:00 IST: assets and documents added / deleted last quarter, grouped by member and category, with values, who did it, family net worth and change since last quarter, **PDF attached**, past reports kept in the app. "No changes this quarter" when empty. Can be run manually (Reports > Run now).
- **Recently Deleted** bin (30 days, restore), full **activity log** per member and family.
- **Roles**: admins; adults edit their own assets and see others only when granted; minors have no login. Optional **second-admin approval** for deleting expensive assets or members.
- **Simple sign-in**: the only check is a 6-digit code emailed to the address entered (no password, PIN, lock screen or family passphrase). New users either enter fresh details or **continue with Google / Gmail**. Each family's data is kept separate by Row Level Security; documents are still encrypted (AES-256-GCM) and the key is kept with the family's record. Screenshot blocking on Android, app-switcher blur on iOS, only last 4 digits of bank accounts stored, masked IDs.
- **Home page** before sign-in follows the supplied design (hero, joint-ownership card, category cards with the papers each needs, feature tiles). Every signed-in page has a top bar with **"Go back to main page"** and **"Log out"** buttons.
- **Sample data**: "Try the demo family" on the home page, or **Load sample data** inside an empty vault.
- **Installable & offline**: the web build is a Progressive Web App (manifest + service worker, `scripts/make-pwa.mjs`). On a phone or PC, open the site in Chrome / Edge and choose **Install** (iPhone: Share > Add to Home Screen). In offline mode all data stays in that device's browser storage.
- **Exports**: PDF statement, Excel (one sheet per category), CSV, encrypted JSON backup (with documents), ZIP of all documents as `Member/Category/Asset/…`; per member, per category or whole family. **Imports**: JSON restore and Excel template.
- Reminders (premiums, locker rent, loan dues, insurance / PUC, licence, passport, document expiry), global search incl. document titles / numbers, nominee readiness checklist, value history, INR formatting, DD-MM-YYYY, multi-currency, light / dark, English + Hindi / Telugu / Tamil / Kannada labels, large touch targets.

## Run it

```bash
npm install
npm run web          # browser
npm start            # then scan the QR code with Expo Go (Android / iOS)
```

With no cloud keys the app runs in **offline demo mode**: data stays on the device and every email
(sign-in codes, change alerts, quarterly reports with PDF) is delivered to the in-app **Dev Mailbox** (📬 icon).
Tap **"Try the demo family"** to load Ravi, Lakshmi and their 5 children with assets in every category and sample documents.

### Go live with Supabase + Resend
1. Create a Supabase project. Run `supabase/migrations/*.sql` (SQL editor or `supabase db push`). Enable `pg_cron` and `pg_net`, then set
   `alter database postgres set app.functions_url = 'https://<ref>.functions.supabase.co'; alter database postgres set app.cron_secret = '<random>';`
2. Auth > Providers > Email: enable "Email OTP" (6-digit code). For "Continue with Google": Auth > Providers > Google, paste a Google Cloud OAuth client ID / secret, and add your web address and `assetsvault://auth` (phones) to the redirect URLs. Without it, the app offers "Continue with Gmail", which verifies the Gmail address with an emailed code.
3. Deploy functions: `supabase functions deploy send-email` and `supabase functions deploy quarterly-summary --no-verify-jwt`; set secrets
   `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET` (same value as `app.cron_secret`).
4. Create `.env` in the app:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>
   ```
5. Build phones apps with EAS: `npx eas build -p android` / `-p ios`.

## Publish on the web (GitHub + Vercel)

`vercel.json` is included: Vercel runs `npm ci` and `npm run build:web` and serves `dist/` (all app routes fall back to `index.html`).
1. Put this folder in a GitHub repository (GitHub Desktop: File > Add local repository > Publish repository).
2. On vercel.com: Add New > Project > Import that repository > Deploy (no settings to change).
3. Optional cloud mode: add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` under Settings > Environment Variables and redeploy. Without them the site runs in offline mode and each visitor's data stays in their own browser.

## Tests

```bash
npm test             # 66 Jest tests: acceptance criteria + features (uses pdftotext, unzip, python3-openpyxl to open the exports)
npm run test:rls     # Row Level Security on a throw-away Postgres 16 with the real migration (21 checks)
npm run build:web && npm run e2e   # 26 end-to-end checks in Chromium against the real web build
```

## Known limits
- Camera "auto-crop" uses the system crop step after capture; automatic edge detection needs a native document-scanner module (e.g. `react-native-document-scanner-plugin`) in a custom dev build.
- The Supabase adapter and Edge Functions are written against the documented APIs but were not run against a live Supabase project (no credentials were provided). The SQL and RLS policies were tested on real Postgres.
- In the web demo the session lives in browser storage; on phones it is in the Keychain / Keystore.
- Because sign-in no longer uses a family passphrase, anyone who controls a member's email inbox can open that family's vault, and the document key is stored with the family record (protected by RLS) rather than known only to the family.
- The landing-page illustrations were cropped from the supplied design screenshots, so they are low resolution (about 440 px wide). Replace `assets/landing/*.jpg` and regenerate `src/components/landingImages.ts` with full-size art.
