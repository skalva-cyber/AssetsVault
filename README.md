# AssetsVault – Personal Finance Manager (Hacktheon)

A secure family vault for **any family, anywhere in the world** to **track and document** every asset of a household, with full copies of all
related documents. **10 languages** and **15 currencies**. Tracking only: no trading, payments or money movement. No medical data.

**▶ Watch the 5-minute demo on Loom (with the AI section): https://www.loom.com/share/562f1e46d0744edbbb6b0dc399438d4d**

**Links for judges**
- Live app: https://assetsvault.vercel.app
- Demo video: https://www.loom.com/share/562f1e46d0744edbbb6b0dc399438d4d
- Product plan (PDF): https://github.com/skalva-cyber/AssetsVault/blob/main/docs/AssetsVault-Plan.pdf
- Windows installer (latest release): https://github.com/skalva-cyber/AssetsVault/releases/latest

Runs on the web (https://assetsvault.vercel.app, also on any phone), installs on a phone's home screen, and installs on a **Windows laptop as its own app** from a setup file:
**[Download the latest Windows installer](https://github.com/skalva-cyber/AssetsVault/releases/latest)** (`AssetsVault-Setup-<version>.exe`; see [Desktop app](#desktop-app-windows-installer)).

**✨ AI-powered**: AI fills in the forms from a spoken sentence or a photo of a document, and an AI agent reads bank and broker
statement emails to propose new balances. See [How AI is used](#how-ai-is-used). The whole app was designed, coded, tested and
translated with **Claude Code** (Anthropic).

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
| `desktop/` | Desktop app (Electron) and the Windows setup script `installer.nsi` |
| `docs/AssetsVault-Plan.pdf` (+ `.docx`) | Product plan: problem, users, features, AI, architecture, security, status, roadmap, metrics, risks |
| `installer/AssetsVault-Setup-1.0.0.exe` | Old 1.0.0 Windows installer (web-only build of 28 Nov; get the current one from [Releases > Latest](https://github.com/skalva-cyber/AssetsVault/releases/latest)) |
| `docs/test-summary.md` | Latest result of the 5-run test suite |
| `presentations/AssetsVault-mobile-deck.pptx` (+ `.pdf`) | 26-slide deck with phone screenshots: any family, transfers, Antiques, full translations, guided setup, say-or-snap quick add, simple mode, nominee hand-over, the Windows app, and the statement agent |
| `presentations/AssetsVault-desktop-deck.pptx` (+ `.pdf`) | 29-slide deck for the desktop version, incl. the easier-to-use features, the Windows installer, transfers, languages and the statement agent |
| `media/AssetsVault-walkthrough.mp4` | 4 min 58 s narrated demo (voice + captions): what the app is, the problem it solves, where it runs (web, phone, Windows installer), every feature, the easier-to-use features on a phone, the statement agent, then **how AI is used** (the on-device AI understanding a sentence with no keyword, which models and makers, optional online AI, AI never changes a balance on its own) then what's next, and a concluding statement. On Loom: https://www.loom.com/share/562f1e46d0744edbbb6b0dc399438d4d |
| `media/AssetsVault-statement-agent-walkthrough.mp4` | 4 min 20 s narrated deep-dive on the statement agent only |
| `media/screenshots/mobile/`, `media/screenshots/desktop/` | Screenshots of every screen (phone 400×860, desktop 1440×900); `agent-*.png` show the statement agent |


## What's inside

| Area | Where |
| --- | --- |
| Business rules (framework-free, fully tested) | `src/core/` – `service.ts`, `quarterly.ts`, `statements.ts` (statement agent), `exports.ts`, `crypto.ts`, `categories.ts` |
| Offline backend that emulates Supabase (OTP auth, RLS, private storage, signed URLs) | `src/core/backend.ts` |
| Supabase backend adapter | `src/backend/supabase.ts` |
| Screens (Expo Router) | `src/app/` |
| Database schema + RLS, cron | `supabase/migrations/` |
| Edge Functions (quarterly summary through Brevo or Resend: skips quarters with no additions or deletions) | `supabase/functions/` |
| Tests | `tests/` (Jest), `supabase/tests/` (RLS on real Postgres), `e2e/` (browser) |

### Features
- **Tabs**: one per family member + "Family (consolidated)". Adding a member creates their tab at once. Swipe or tap to switch.
- **19 built-in categories** (lands, apartments, houses, agricultural lands, demat, bank, loans to individuals / companies, jewellery, **diamonds** (carat, cut, colour, clarity, GIA / IGI certificate), **antiques** (item, period, origin, condition, appraisal and provenance papers), watches, lockers, cash, vehicles, term / accidental / life insurance, and **Loans Taken (Debts)**, which is subtracted from net worth) + **custom categories with custom fields**. Categories are configuration (`src/core/categories.ts`).
- **Document vault on every asset and identity record**: unlimited PDFs / images / camera scans (crop), multi-page scan → one PDF, document type per category, number, issue / expiry dates, notes. 25 MB per file. **Encrypted on the device with AES-256-GCM** before upload; the server only stores ciphertext; downloads go through 60-second signed URLs. "Missing documents" badges and a Document Checklist screen.
- **Joint ownership** with % (must total 100%); joint assets counted once in the family total. Reassign between members.
- **Transfers by the head of household**: on any asset, "Transfer to another member" hands the whole asset (details, documents and history) to someone else in one tap. On a member's page, "Transfer all of X's assets" moves everything that member owns at once (e.g. after a marriage, a move abroad or a succession); joint owners keep their share. Nothing is retyped, and every member is emailed.
- **Any family, any language, any currency**: **every screen, form, field and option** is translated into English, हिन्दी, తెలుగు, தமிழ், ಕನ್ನಡ, Español, Français, Deutsch, Português and 中文 (each device picks its own in Settings or on the home page; demo data and emails stay as typed / in English). The family picks its own **base currency** (INR, USD, EUR, GBP, AED, SGD, CAD, AUD, JPY, CNY, SAR, CHF, ZAR, NZD, MYR); all totals convert at the family's own rates, with Indian digit grouping only for rupees.
- **Easier to use**:
  - **Guided setup** (Settings > Guided setup, offered on an empty vault): 3 steps (who is in your family, what kinds of assets you own, add the first one). The Family tab then shows a **"Still to add"** list until each kind is recorded.
  - **Quick add**: type or **say** one sentence ("Gold chain 40 grams 22 carat worth 3 lakh for Lakshmi") and the form fills itself (✨ AI: an on-device model works out the kind of asset; see [How AI is used](#how-ai-is-used)): category, owner, value, weight, purity and more. Voice uses the browser's speech recognition (Chrome / Edge).
  - **Snap or upload a document**: a photo or PDF of an RC, policy, sale deed, patta, passbook, GIA / IGI report or bill is read on the device (PDF text, or OCR for photos), the form is pre-filled, and the document is attached on save. You always check before saving.
  - **Simple mode** (Settings): bigger text and buttons, only the essentials, plus **Say it**, **Snap a document** and **Ask family for help** (emails the other adults).
  - **Nominee hand-over** (Settings, admins): nominees, where the papers are kept, and an **inactivity check** (60 / 90 / 180 days without an admin opening the app). A **sealed hand-over pack** is one HTML file that opens in any browser, offline, only with your passphrase (AES-256-GCM).
  - **Backup reminder**: every month or 3 months the Family tab reminds you to save the encrypted backup (to Google Drive, OneDrive or a pen drive).
- **Driving licence and passport** per member (+ copies), masked numbers, expiry reminders emailed at 6, 3 and 1 month.
- **Emails**: every add / update / delete of an asset, document, identity or member emails **all members** (minors via their guardians). One person's edits are grouped: an email goes out once that person has made **no further edits for 45 seconds** (so always within 1 minute of the last change), and a batch never waits more than 10 minutes. Emails never contain full account / ID numbers or document images. Failed sends retry 3 times, then show to admins. Delete alerts and the quarterly summary cannot be turned off.
- **Quarterly summary** on 1 Jan / Apr / Jul / Oct at 09:00 IST: assets and documents added / deleted last quarter, grouped by member and category, with values, who did it, family net worth and change since last quarter, **PDF attached**, past reports kept in the app. **Sent only when something was added or deleted that quarter**; a quiet quarter is saved in the app as "No changes this quarter" but nobody is emailed. Can be run manually (Reports > Run now).
- **Statement agent** (🤖 on the Family tab): reads statement emails from banks (SBI, HDFC, ICICI, Axis, Kotak, PNB, Bank of Baroda, Canara, Union, IDFC FIRST, Yes, IndusInd, India Post) and brokers / depositories (Zerodha, Groww, Upstox, Angel One, ICICI Direct, HDFC Securities, Kotak Securities, 5paisa, Motilal Oswal, CDSL and NSDL consolidated statements). It reads the **closing balance or holdings value** from the email body or its PDF, matches it to the account by bank + last 4 digits or broker + client ID / DP ID, and updates the asset's value, so all members get the usual update email. See [Statement agent](#statement-agent) below.
- **Recently Deleted** bin (30 days, restore), full **activity log** per member and family.
- **Roles**: admins; adults edit their own assets and see others only when granted; minors have no login. Optional **second-admin approval** for deleting expensive assets or members.
- **Simple sign-in**: the only check is a 6-digit code emailed to the address entered (no password, PIN, lock screen or family passphrase). New users either enter fresh details or **continue with Google / Gmail**. Each family's data is kept separate by Row Level Security; documents are still encrypted (AES-256-GCM) and the key is kept with the family's record. For the most sensitive papers an admin can turn on an optional **extra lock** (Settings > Security): a passphrase only the family knows, never stored or sent, so those files cannot be opened from the server's copy. Removing an adult member makes a new family key for files added after that. Screenshot blocking on Android, app-switcher blur on iOS, only last 4 digits of bank accounts stored, masked IDs.
- **Home page** before sign-in follows the supplied design (hero, joint-ownership card, category cards with the papers each needs, feature tiles). Every signed-in page has a top bar with **"Go back to main page"** and **"Log out"** buttons.
- **Sample data**: "Try the demo family" on the home page, or **Load sample data** inside an empty vault.
- **Installable & offline**: the web build is a Progressive Web App (manifest + service worker, `scripts/make-pwa.mjs`). On a phone or PC, open the site in Chrome / Edge and choose **Install** (iPhone: Share > Add to Home Screen). In offline mode all data stays in that device's browser storage.
- **Exports**: **Download everything (Excel)**: one workbook with every asset (all on one sheet and one sheet per category), members, driving licence and passport details, the list of documents, loan repayments, value history, reminders, custom categories, the activity log and the bin (admins get full PAN/Aadhaar/account/ID numbers, others see them masked; Export & import, also linked from Settings > Data). Also PDF statement, Excel (one sheet per category), CSV, encrypted JSON backup (with documents), ZIP of all documents as `Member/Category/Asset/…`; per member, per category or whole family. **Imports**: JSON restore and Excel template.
- Reminders (premiums, locker rent, loan dues, insurance / PUC, licence, passport, document expiry), global search incl. document titles / numbers, nominee readiness checklist, value history, DD-MM-YYYY, multi-currency, light / dark, large touch targets. Works on phones down to 360 px wide with no sideways scrolling (checked in the browser tests).

## New in December 2026 (from the product review)

- **Debts and true net worth**: "Loans Taken (Debts)" (home, vehicle, gold, personal, education loans, credit cards) count as negative, so the Family tab shows *owned − owed*; a debt can be linked to the asset it is secured against, which then shows your equity.
- **Net worth over time** chart, allocation bar, change since last quarter, value "as of" with a "Still right" button, and gain since purchase.
- **Gold, silver and diamond rates**: type or fetch today's rates and re-value all jewellery from weight × purity (or carats) in one step; live exchange rates too.
- **Ready-made templates** for builders (flats per site), landowners (plots per layout) and jewellers (stock per counter) with Unsold / Booked / Sold status, bulk add of up to 200 units and a "what's left" summary.
- **Jewellery photo gallery**, "Save and add another like this", "What describes you best?" in setup.
- **Reminders** you create yourself (monthly / yearly), Done, Snooze, Add to calendar; document expiry emails a month ahead; optional daily digest instead of instant emails.
- **Documents**: "Not needed" for checklists, "Fully documented X of Y", reading dates and numbers off a PDF or photo, and searching inside documents (text kept encrypted).
- **Share securely** one asset or document with a lawyer, bank or buyer (passcode + expiry, revocable) and a **net worth statement PDF** for a visa or loan.
- **Security**: 2-step sign-in with an authenticator app (enforced by the server once `supabase/migrations/20261201000000_mfa_required.sql` is applied), Face ID / fingerprint / Windows Hello lock, device list, sign out everywhere else, view-only members and hidden amounts.
- **Nominee hand-over**: warnings 30 / 14 / 7 / 1 days before, pause while travelling, and a pack per nominee limited to what they should see.
- Settings in four tabs, activity filters, two-column layout on big screens, collapsible category groups on long member tabs.

## United States, India and Global families (December 14, 2026)

- **Region** (Settings > Household): 🇺🇸 United States (USD, MM-DD-YYYY, $1,250,000), 🇮🇳 India (INR, DD-MM-YYYY, ₹12,50,000, IST) or 🌐 Global (USD, YYYY-MM-DD). Changing it moves the family currency too (values kept) unless you keep the current one. Each member can show dates and numbers their own way on their device (Settings > You).
- **Suggested at first sign-in** from the device's time zone and language, then the country the site's server sees (`api/geo.ts` returns only a 2-letter country). The person sees the suggestion and can change it before the vault is created. Sign-in and encryption are unchanged.
- **US IDs**: SSN **last 4 digits only** (a full SSN is refused and never stored), State ID with issuing state and expiry reminders, "Driver's license" wording. India keeps PAN and Aadhaar; NRI families can add both.
- **Miller family sample** for US vaults (home and mortgage, checking, high-yield savings, 401(k), Roth IRA, 529, term life), every item tagged "Sample data".
- **Statement agent, US**: Chase, Bank of America, Wells Fargo, Citibank, Capital One, Fidelity, Vanguard and Charles Schwab, each tested on sample statements in common layouts (`tests/us-statements.test.ts`), not yet on real ones.
- **US fields by asset country**: a US house asks for Parcel ID / APN, county, ZIP code, HOA and whether it is in a revocable living trust; bank accounts take an ABA routing number (checksum checked) and a POD beneficiary; "Brokerage & Retirement Accounts" covers 401(k), IRA, 529 and HSA with beneficiaries and TOD; cars take a VIN (check digit checked) and a registration renewal reminder; US loans add mortgage, HELOC, auto and student loans; US papers (deed, title insurance, 1099s, vehicle title). An India asset in the same family keeps survey number, IFSC, RC and PUC.
- **US Assets ($) and India Assets (₹) tabs** next to Family when a family has both, plus a **By country** card and a country filter in Search. The sign-in screen shows the suggested region with a Change button.
- **U.S. privacy wording** is a draft for legal review (`docs/us-privacy-draft.md`) and is not on the live privacy page.

## Statement agent

How it works (`src/core/statements.ts`, screen `src/app/statements.tsx`):
1. **Find**: Gmail is searched read-only for emails from known bank and broker domains with words like "statement", "holdings" or "closing balance" (last 120 days). Forwarded emails are recognised by the bank name in the text.
2. **Read**: the closing balance / portfolio value, the account's last 4 digits or client / DP ID, and the statement date are read from the email body and from text PDFs attached to it. Opening balances, dates and account numbers are never mistaken for the balance. Password-protected PDFs are flagged as "Enter the balance" instead of guessed.
3. **Match**: *high* confidence = same bank / broker **and** same account number or client ID; *medium* = the only account at that bank / broker; otherwise the admin picks the account.
4. **Update**: high-confidence matches are applied automatically (an admin can switch this off); everything else waits under **Needs you** with Update / Ignore buttons. An older statement never overwrites a newer one, and an email is never read twice.
5. **Tell the family**: each update goes through the normal asset update, so every member is emailed and it shows in the activity log and value history.

Privacy: read-only Gmail scope; the token stays in the browser tab and is never stored; only the extracted figures and a one-way hash of each message id are kept (never the email text or attachments); account numbers in subject lines are cut to the last 4 digits. Only a family admin can run it. It never sends, changes or deletes email and never moves money.

**Demo**: in offline mode, Statement agent > **Check emails now** reads a sample inbox for the demo family (SBI PDF statement, HDFC and Groww emails, Zerodha PDF, a password-protected ICICI PDF, a Kotak statement for an account not in the vault, an older SBI statement and a promotion). You can also paste or upload a statement yourself.

**Connect real Gmail** (web):
1. Google Cloud Console: create a project, enable the **Gmail API**, set up the OAuth consent screen (add your family's Gmail addresses as test users while it is in testing), and create an **OAuth client ID** of type *Web application* with your site as an authorised JavaScript origin (e.g. `https://assetsvault.vercel.app`).
2. Add `EXPO_PUBLIC_GOOGLE_CLIENT_ID=<client id>` (Vercel: Settings > Environment Variables) and redeploy. A **Connect Gmail (read-only)** button appears on the Statement agent page.
3. `gmail.readonly` is a restricted Google scope: up to 100 test users work straight away; opening it to the public needs Google's app verification.

With Gmail connected, the agent checks when you open its page (if the last check is over 6 hours old) and whenever you tap **Check emails now**.

## How AI is used

| Where | What the AI does | Which AI (maker) | Runs where |
| --- | --- | --- | --- |
| **Say it** (quick add, simple mode) | Turns speech into text, then works out the kind of asset; rules pick out value, owner, weight, purity, last 4 digits | Browser speech recognition; **all-MiniLM-L6-v2** sentence-similarity model (MiniLM by **Microsoft**, trained by the sentence-transformers team at TU Darmstadt), via Hugging Face Transformers.js | On the device |
| **Snap a document** | Reads a photo of a deed, RC, policy, passbook or bill, then picks the kind of asset and the document type and fills the form | **Tesseract** neural-network (LSTM) OCR; all-MiniLM-L6-v2 (Microsoft) | On the device; the photo is never uploaded |
| **Statement agent** | An agent that finds statement emails, reads the closing balance, matches the account and proposes the update | Built-in reader; plus **online AI** for statements the rules can't read | Device; online AI through the app's own server |
| **Online AI (optional)** | Understands any wording for say it / snap it and reads unusual statements | **Claude** (**Anthropic**) when `ANTHROPIC_API_KEY` is set on Vercel, else **GitHub Models** (default `openai/gpt-4.1-mini`, **OpenAI**) when `GITHUB_MODELS_TOKEN` is set | Vercel function `api/ai.ts`; nothing is stored |
| **Building the app** | Design, code, tests, translations into 10 languages, video script and decks | **Claude Code** (**Anthropic**) | Development |

Rules for the AI (`src/core/aiFill.ts`, `src/lib/ai.ts`):
- **AI proposes, you decide.** Every AI answer is checked against the family's own categories, members, dropdown options, dates and known banks; anything that doesn't fit is dropped. The form is shown to you before saving. An AI-read statement balance is **never applied automatically**, even with auto-update on.
- **No models from Chinese companies.** On-device: Microsoft's MiniLM (all-MiniLM-L6-v2). Online: Anthropic's Claude, or GitHub Models limited in code to OpenAI, Microsoft, Meta or Mistral models.
- **Works without any key.** The on-device model is the default; with no internet or with AI switched off (Settings > AI help) the built-in rules still fill the form.
- The screens that use AI carry an **✨ AI-powered** label, and the home page has a **How AI helps** section.

**Turn on online AI (optional)**: GitHub Models is free and rate-limited. On GitHub: Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token; under *Account permissions* set **Models** to **Read-only**; generate and copy it. In Vercel: Project > Settings > Environment Variables, add `GITHUB_MODELS_TOKEN` (Production), then redeploy. Settings > AI help then shows "GitHub Models". For Claude, add `ANTHROPIC_API_KEY` instead; it takes priority.

**Email sign-in codes to the real inbox**: without a cloud account the 6-digit code is shown on screen. To email it instead, add Gmail in Vercel (Project > Settings > Environment Variables, Production): `GMAIL_USER` (the Gmail address that sends) and `GMAIL_APP_PASSWORD` (a Google app password: Google Account > Security > 2-Step Verification on > App passwords; never the normal password). Redeploy. The sign-in page then says "Email sign-in" and the code is no longer shown. If Google says app passwords are not available, use Brevo instead (free, 300 emails a day, no domain needed): `BREVO_API_KEY` + `BREVO_FROM` (a sender address verified in Brevo; the spelling `BRAVO_` is accepted too). Resend also works (`RESEND_API_KEY` + `RESEND_FROM`, with a verified sending domain). The function `api/send-code.ts` sends only a fixed message with a 6-digit code, only from this site, at most 5 codes per address per 10 minutes. The demo family (`@example.com`) still shows its code on screen.

**Forward statements by email (optional)**: each family can get its own address, `<family>-<4 letters>@<your mail domain>`. Point your mail provider's inbound webhook (Postmark, Brevo or Resend) for that domain at `https://<your site>/api/inbound-email`, and add in Vercel: `INBOUND_EMAIL_SECRET` (long random text; the webhook sends it as the `x-inbound-secret` header, a Bearer token, the Basic auth password or `?secret=`), `INBOUND_EMAIL_DOMAIN` and `EXPO_PUBLIC_INBOUND_DOMAIN` (the mail domain, e.g. `vault.getassetsvault.com`) and `SUPABASE_SERVICE_ROLE_KEY` (server only, never in the app). Run migration `20261215000000_inbound_statements.sql`. Only adult members of the family may forward; each statement is read, account numbers are cut to the last 4 digits, and it waits under "Needs you" on the Statement Agent screen until an admin says OK. Without these settings the app shows "Connect mail domain to enable forwarding".

## Run it

```bash
npm install
npm run web          # browser
npm start            # then scan the QR code with Expo Go (Android / iOS)
```

With no cloud keys the app runs in **offline demo mode**: data stays on the device and every email
(sign-in codes, change alerts, quarterly reports with PDF) is delivered to the in-app **Sample emails** screen (📬 icon).
Tap **"Try the demo family"** to load a sample family (Ravi, Lakshmi and their 5 children) with assets in every category and sample documents.

### Go live with Supabase + Resend
1. Create a Supabase project. Run `supabase/migrations/*.sql` (SQL editor or `supabase db push`). Enable `pg_cron` and `pg_net`, then set
   `alter database postgres set app.functions_url = 'https://<ref>.functions.supabase.co'; alter database postgres set app.cron_secret = '<random>';`
2. Auth > Providers > Email: enable "Email OTP" (6-digit code). For "Continue with Google": Auth > Providers > Google, paste a Google Cloud OAuth client ID / secret, and add your web address and `assetsvault://auth` (phones) to the redirect URLs. Without it, the app offers "Continue with Gmail", which verifies the Gmail address with an emailed code.
3. Family change emails go through this site's `/api/send-email` (same Brevo/Gmail/Resend settings as the sign-in codes), so the `send-email` edge function is optional. Quarterly summary email: deploy `supabase/functions/quarterly-summary/index.ts` (one file; CLI `supabase functions deploy quarterly-summary --no-verify-jwt`, or paste it in Dashboard > Edge Functions > Deploy a new function > Via Editor with Verify JWT off), set its secrets `CRON_SECRET` (any long random text), `BREVO_API_KEY` and `BREVO_FROM` (same as in Vercel; `RESEND_API_KEY` + `EMAIL_FROM` also work), then schedule it in Dashboard > Integrations > Cron: `30 3 1 1,4,7,10 *` (09:00 IST on 1 Jan/Apr/Jul/Oct), type Supabase Edge Function, POST `quarterly-summary`, header `x-cron-secret: <CRON_SECRET>`. Quiet quarters send nothing; a quarter already sent (from the app or the function) is never sent twice.
4. Create `.env` in the app:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>
   ```
5. Build phones apps with EAS: `npx eas build -p android` / `-p ios`.
6. Keep the free Supabase project awake (it pauses after 7 days with no activity). Two GitHub Actions do this:
   - `.github/workflows/supabase-keepalive.yml` runs twice a day. It calls `keepalive_ping()` (migration `20261214000000_keepalive.sql`), a real write to a one-row heartbeat table that holds no family data, then makes a database read and checks the auth service answers HTTP 200. Supabase counts only real database activity, so the old every-3-days refused read was not enough and the project paused in December 2026. If a run fails (for example "Could not resolve host", which means the project is paused), the job goes red and emails an alert through Brevo straight away. It also keeps both scheduled workflows switched on, since GitHub turns off schedules in a repo with no commits for 60 days.
   - `.github/workflows/supabase-reminder.yml` emails a reminder every 6 days, through Brevo, listing the latest keep-alive runs; the subject starts with ALERT when the latest run failed.
   - Add these in repo Settings > Secrets and variables > Actions > New repository secret: `SUPABASE_ANON_KEY` (same as `EXPO_PUBLIC_SUPABASE_ANON_KEY`), `BREVO_API_KEY` (same as in Vercel) and `REMINDER_EMAIL` (a sender verified in Brevo, used as sender and recipient). Optional variable `SUPABASE_URL` for a different project.

## Desktop app (Windows installer)

Download the latest **AssetsVault-Setup-&lt;version&gt;.exe** from **[Releases > Latest](https://github.com/skalva-cyber/AssetsVault/releases/latest)** (about 90 MB; current build 1.2.3: laptop storage + Upload to web with the three-way merge) and run it on any Windows 10 / 11 laptop and run it: Next, choose a folder, Install, Finish. No administrator rights are needed. It creates an **AssetsVault** shortcut on the desktop and in the Start menu, opens in its own window, and appears in Settings > Apps for uninstalling.

- The installer is not code-signed, so Windows SmartScreen may say "Windows protected your PC": click **More info > Run anyway**.
- **Your data stays on the laptop.** Since version 1.2.0 the app keeps the whole family vault (assets, members, ID details, documents) on the laptop by default, with no web account needed. It is stored encrypted (AES-256-GCM) with a device key that Windows protects for your Windows user account (Electron `safeStorage`, i.e. Windows DPAPI), so copying the app's data folder to another account or PC does not reveal it. Older unencrypted laptop data is sealed automatically on first start.
- **Upload to web** (☁️ on the home screen, Settings > Data, or menu AssetsVault > Upload to web…): copies the laptop family to your web portal at https://assetsvault.vercel.app so you can open it on any phone or computer.
  1. Pick the **designated email**: the email of a family admin (to use a new address, first put it in that admin's profile).
  2. AssetsVault emails a 6-digit code to it. Entering the code proves the address and **creates the web account if it does not exist yet**. (Accounts with 2-step sign-in also enter their authenticator code.)
  3. Confirm. **First upload**: the web family is created with the same family id and encryption key, and every item and document is copied (documents stay encrypted). **Uploading again**: choose **Merge** (default, a three-way merge against what both sides held after the last upload, so a wrong laptop clock cannot overwrite newer web edits: items changed only on the laptop go up; items added or changed only on the web are kept; items changed on both are counted as conflicts and the later edit is kept; deletions on either side stay deleted, and items emptied from the laptop's bin are removed on the web too) or **Replace** (the web copy becomes exactly the laptop copy; web-only assets and documents are removed). If the account already has its own family made on the website, the laptop data is added into that family and nothing online is removed. The card shows the last upload in the laptop's own time zone.
  4. The designated email receives **the web link, the sign-in email and how to sign in**. There is no password to send: AssetsVault never uses passwords; on the website you enter the email and type the 6-digit code it sends (Gmail users can also press Continue with Google). A family passphrase, if the family chose one, is never emailed. Every adult in the family with an email can sign in on the web too.
- Prefer working in the web account directly? Menu **AssetsVault > Use my web account instead** (or the link on the sign-in screen); **Keep data on this laptop** switches back. A laptop that was already signed in to the web account before 1.2.0 keeps using the web account until you switch.
- The app window's address is `app://assetsvault`, and Supabase does not answer calls made directly from it, so the app sends its web-account calls through itself (`app://assetsvault/__sb/<project>.supabase.co/...`, forwarded by `desktop/main.js`, only `*.supabase.co`). If the web account can't be reached, the message says why (for example `net::ERR_NAME_NOT_RESOLVED` when the Supabase project is paused).
- Build it with the live site's public `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` in a git-ignored `.env.local`, so Upload to web can reach the web portal.
- **Open web app** (menu bar) opens the website in your normal browser.
- Installs for the current Windows user only: no admin rights, nothing changed for other users.
- **Mac (unsigned):** a Universal `.dmg` (Apple Silicon + Intel) is built by GitHub Actions (`.github/workflows/mac-dmg.yml`, on a `macos-15-intel` runner; download it from the run's artifacts or a Release). It is ad-hoc signed but not notarized, so macOS warns the first time: open it from **System Settings > Privacy & Security > Open Anyway** ([steps](docs/mac-release-notes.md)).
- Build it yourself on Windows, macOS or Linux (needs Node and NSIS's `makensis`): `cd desktop && npm install && ./build-installer.sh`. A Mac `.dmg` or Linux AppImage: `npm run dist:mac` / `npm run dist:linux`.

## Publish on the web (GitHub + Vercel)

`vercel.json` is included: Vercel runs `npm ci` and `npm run build:web` and serves `dist/` (all app routes fall back to `index.html`).
1. Put this folder in a GitHub repository (GitHub Desktop: File > Add local repository > Publish repository).
2. On vercel.com: Add New > Project > Import that repository > Deploy (no settings to change).
3. Optional cloud mode: add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` under Settings > Environment Variables and redeploy. Without them the site runs in offline mode and each visitor's data stays in their own browser.

## Tests

```bash
npm test             # 265 Jest tests (incl. tests/region.test.ts, tests/us-fields.test.ts and tests/us-statements.test.ts) (incl. tests/upload.test.ts: Upload to web on the in-memory cloud and on the real Supabase rules, laptop encryption, Download everything): acceptance criteria + features (uses pdftotext, unzip, python3-openpyxl to open the exports)
npm run test:rls     # Row Level Security on a throw-away Postgres 16 with the real migration (21 checks)
npm run build:web && npm run e2e   # 44 end-to-end checks (incl. a US phone: Miller sample in $, SSN last 4, By country, US fields by asset country, region switch) in Chromium against the real web build (incl. the AI path with a stand-in AI server, a 360 px phone check, Hindi/Spanish screens, currency, transfers, guided setup, quick add, RC PDF pre-fill, simple mode and the sealed hand-over pack)
```

Desktop app (laptop mode, encryption, Upload to web screen, restart, upgrade from unencrypted data): `cd desktop && npm ci && npm run copy-web`, then `xvfb-run -a node e2e/desktop/run.cjs` (13 checks, incl. Upload to web reaching a stand-in web account through the app; a stand-in for Windows DPAPI is used on Linux test machines only).

## Known limits
- **Translations** were written by hand for every screen; emails, PDFs and Excel exports are still in English, and demo data is not translated. Native speakers should review the wording before launch.
- **On-device AI** downloads its model (about 25 MB) from the Hugging Face CDN the first time and only picks the kind of asset and document type (it compares the text with a description of each kind, and leaves the choice to you when two are close); it can't read figures from statements. **GitHub Models and Claude** were not run live from this build environment (no key was provided); the server code follows their documented APIs and the app path is tested with a stand-in server.
- **Document reading** uses PDF text on the device and Tesseract OCR (loaded from a CDN) for photos; blurred photos or scanned PDFs may only fill a few fields. **Voice** needs Chrome or Edge.
- The **inactivity check** and **unattended statement agent** need a server job (Supabase cron) to email nominees or read Gmail when nobody opens the app; in this build they run when the app is opened. **Google Drive / OneDrive backup** saves a file you then put there yourself; direct upload needs a Google / Microsoft client ID.

### Needs your own accounts before going live
| What | Why |
| --- | --- |
| Supabase project (URL + anon key) and Resend API key | Real email codes, cloud storage and real family emails |
| Google Cloud client ID (Gmail read-only, Drive) | "Continue with Gmail", the statement agent on a real inbox, direct Drive backup |
| Supabase cron (or any server) | Daily statement check, nominee inactivity emails, quarterly summary |
| Gmail address + Google app password (`GMAIL_USER`, `GMAIL_APP_PASSWORD`), optional | Emails sign-in codes to the real inbox instead of showing them on screen |
| GitHub token with Models: read (`GITHUB_MODELS_TOKEN`) or Anthropic key (`ANTHROPIC_API_KEY`), optional | Online AI for any wording and unusual statements; the on-device AI works without it |
| Code-signing certificate; Apple and Google Play developer accounts | No SmartScreen warning; store apps for iPhone and Android |
| Domain (getassetsvault.com) | Point it at Vercel when you are ready |
- Camera "auto-crop" uses the system crop step after capture; automatic edge detection needs a native document-scanner module (e.g. `react-native-document-scanner-plugin`) in a custom dev build.
- The Supabase adapter and Edge Functions are written against the documented APIs but were not run against a live Supabase project (no credentials were provided). The SQL and RLS policies were tested on real Postgres.
- The statement agent runs in the browser while the app is open (on opening its page or on demand). A fully unattended daily run needs a server job holding a Gmail refresh token, which also needs Google's verification for the restricted Gmail scope. Statements that are scanned images, or PDFs whose fonts don't expose text, can't be read automatically; the agent then asks for the balance.
- In the web demo the session lives in browser storage; on phones it is in the Keychain / Keystore.
- Because sign-in no longer uses a family passphrase, anyone who controls a member's email inbox can open that family's vault, and the document key is stored with the family record (protected by RLS) rather than known only to the family.
- The landing-page illustrations were cropped from the supplied design screenshots, so they are low resolution (about 440 px wide). Replace `assets/landing/*.jpg` and regenerate `src/components/landingImages.ts` with full-size art.
