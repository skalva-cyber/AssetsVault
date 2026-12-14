# Prompt for creating AssetsVault

Nov 28, 2026 (updated Dec 1, 2026) · Srinivas Kalva

Live app: https://assetsvault.vercel.app · Demo video: https://www.loom.com/share/562f1e46d0744edbbb6b0dc399438d4d

## How to use this prompt

This is the complete prompt, from start to finish, for building AssetsVault and everything delivered with it: the app (web, phone and Windows), tests, publishing, decks and the demo video. Copy everything under "The build prompt" into a coding assistant (for example Claude Code) in an empty folder. It describes the AssetsVault app exactly as built on 28-11-2026, so the result should match it screen for screen.

- Attach the two home page design screenshots too, if you have them. The prompt asks for their illustrations to be used on the home page.
- Ask for the phases one at a time. Ask the assistant to run the tests after each phase before moving on.
- The prompt uses an offline demo mode, so it works without any cloud or email accounts. Supabase, Resend and Google sign-in are switched on later with keys.

## The build prompt

Build **AssetsVault**, a private mobile, web and desktop app where any family, anywhere in the world, records every asset it owns, with copies of every document that proves ownership. The sample family is Indian, so INR with Indian digit grouping (₹3,10,00,000), dates as DD-MM-YYYY and times in IST are the defaults, but each family picks its own base currency (INR, USD, EUR, GBP, AED, SGD, CAD, AUD, JPY, CNY, SAR, CHF, ZAR, NZD, MYR; international grouping for non-rupee currencies; totals convert at the family's own rates and switching currency rebases the rates without changing any value) and each device picks one of 10 languages (English, हिन्दी, తెలుగు, தமிழ், ಕನ್ನಡ, Español, Français, Deutsch, Português, 中文) on the home page or in Settings. Translate every screen: headings, buttons, hints, toasts, category names, field labels, dropdown options and document types (a phrase table plus `{placeholder}` patterns, falling back to English; user data and emails stay as typed). A test checks every category, field, option and document type has all 9 translations and that placeholders match.

Who it is for: a whole family or one individual; people spread across countries (parents in one country, children studying or working abroad); a woman keeping a record of all her jewellery; builders tracking unsold flats at each construction site; landowners tracking where their plots are and how many remain unsold; jewellers tracking their stock. Custom categories and custom fields cover the builder, landowner and jeweller cases (for example a "Site" or "Plot location" field and a "Sold / Unsold" option).

### 1. Fixed rules (never break these)

- Tracking only. No trading, payments, money transfers or any money movement. (Handing an asset's record from one family member to another inside the vault is allowed; see Transfers.)
- Financial assets only. No emergency contacts, doctors or medical information anywhere.
- Every asset and every identity record must be able to hold any number of documents (PDFs, images, camera scans). This is a hard requirement.
- Every add, update or delete of an asset, document, identity record or member emails ALL family members. There is also a quarterly summary email.
- One tab per family member plus one consolidated "Family" tab.
- Store each member's driving licence and passport details, with copies and expiry dates.

### 2. Stack

- Expo (React Native + TypeScript, strict), Expo Router with routes in `src/app/`, react-native-web for the browser. One codebase for Android, iOS and web.
- Put all business rules in framework-free TypeScript under `src/core/` so they can be unit-tested without a UI.
- Cloud: Supabase (Postgres with Row Level Security, email OTP auth, private Storage bucket `vault`, Edge Functions, pg\_cron). Email: in cloud mode, family emails go through the site's own Vercel function `api/send-email` using the same mail provider as the sign-in codes (Brevo, Gmail or Resend; shared helper `api/_mail.ts`).
- Define a `Backend` interface with two implementations. `MemoryBackend` is an offline backend that emulates Supabase: OTP auth (hashed codes, 10-minute expiry, 5 attempts), RLS-style isolation between households, private storage with 60-second signed URLs and a 25 MB file limit. `SupabaseBackend` is the real one.
- With no `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` set, the app runs in offline demo mode. Data is persisted on the device (localStorage + IndexedDB on web, AsyncStorage + files on phones). Every email goes to an in-app "Sample emails" screen (📬) instead of being sent.
- Libraries: @noble/ciphers (AES-256-GCM), @noble/hashes (PBKDF2-SHA256, SHA-256), pdf-lib, jszip, xlsx, expo-file-system, expo-secure-store, expo-image-picker, expo-document-picker, expo-sharing, expo-screen-capture, expo-web-browser, expo-linking.

### 3. Members, roles and tabs

- A household has members with name, relation (Husband, Wife, Son, Daughter, Father…), role, date of birth, email, mobile, and PAN / Aadhaar (stored, always masked on screen).
- Roles: admin; adult (edits their own assets, sees others only when an admin grants it); minor (no login; notified through guardians, default the admins). At least one admin must always remain. A guardian (an adult ticked under the child's "Guardians") adds and edits the child's assets, documents and ID details, but not the child's profile. When a non-admin adds or edits an asset, the Owner(s) picker lists only themselves and the children they are guardian of (`ownerChoices()`), matching the edit rule. Only admins add family members: `/setup` and `/member/edit` without an id show "Only the head of the household can set this up." to anyone else, and `/member/edit?id=` for someone else's profile shows "You can only edit your own profile". The note under the Add family member form reads: "Adding a member creates their tab immediately and everyone is emailed. Adults and admins sign in with this email: a 6-digit code is sent to it each time, or they can use Google."
- Main page: a horizontal row of tabs, "👪 Family" first, then one per member, then "+ Member". Tap or swipe to switch. Adding a member creates their tab immediately.
- Family tab: consolidated net worth (joint assets counted once, split by ownership %, insurance cover shown but not counted), bars by member and by category, upcoming reminders, and shortcut buttons: Documents checklist, Reminders, Export / Import, Quarterly reports, Recently deleted, Activity log.
- Member tab: member total, licence and passport cards (masked number, expiry badge, "copies saved" / "copies missing"), assets grouped by category with a docs-count badge and a "Missing: …" badge, and that member's activity.

### 4. Asset categories (19 built in, plus custom and ready-made templates)

Categories are configuration in `src/core/categories.ts`. Each has fields, document types and "recommended documents" that drive the missing-documents badge. Fields can carry a reminder (a date field that creates a reminder).

| Group | Category | Key fields | Recommended documents |
| --- | --- | --- | --- |
| Property | Lands, Apartments, Houses, Agricultural Lands | Address, survey / door no., area + unit, map link, registration no. | Sale deed, Encumbrance certificate, Patta / Khata, Property tax receipt, Chitta / Adangal / 7-12 extract (RTC) for agri land |
| Financial | Stock / Demat Accounts | Broker, client ID, DP ID, login link | CML / Holding statement |
| Financial | Bank Accounts | Bank, branch, account type, last 4 digits only, IFSC, net-banking link; FD / RD sub-items with maturity date | Passbook / Statement |
| Financial | Cash Balance | Location, last updated | none |
| Loans | Loans Given to Individuals | Borrower, address, phone, principal, loan date, interest %, due date (reminder), repayments | Promissory note |
| Loans | Loans Given to Companies | Company, contact person, phone, principal, interest %, due date, terms | Loan agreement |
| Valuables | Jewelry | Type, metal, weight (g), purity, shop | Photo, Bill / Invoice |
| Valuables | Diamonds | Item (loose stone, solitaire ring…), total carat, number of stones, shape, cut, colour (D–K), clarity (FL–I1), natural or lab-grown, certified by (GIA / IGI / HRD / SGL), certificate no. (sensitive), set in, shop | Diamond grading certificate (GIA / IGI / HRD), Bill / Invoice |
| Valuables | Antiques | Item (furniture, painting / artwork, sculpture / idol, coins / banknotes, stamps, silverware / brassware, ceramics / porcelain, textile / carpet, manuscript / book, jewellery (antique), other), period or age, origin / maker, material, condition, appraised by, antiquity registration no. (sensitive), where kept | Photo, Appraisal / valuation certificate (also: provenance / ownership history, antiquity registration certificate, bill, insurance, inheritance document) |
| Valuables | Watches | Brand, model, serial (sensitive), shop | Photo, Warranty card |
| Valuables | Bank Lockers | Bank, branch, locker no., key holder, rent, renewal date (reminder); links to the jewellery stored inside | Locker agreement |
| Other | Vehicles | Type, make / model, registration no., insurance and PUC expiry (reminders) | RC, Insurance policy |
| Insurance | Term, Accidental, Life Insurance | Insurer, policy no., insured member, sum assured, premium + frequency, next premium date (reminder), start / maturity | Policy document |
| Liabilities | Loans Taken (Debts) | Loan type (home, vehicle, gold, personal, education, loan against property, credit card, other), lender (required), last 4 digits, sanctioned amount, interest %, EMI, EMI date (reminder "EMI due"), end date (reminder "Loan ends"), secured against (links to the family's own assets) | Loan sanction letter |

Every asset also has: title, owners with % (must total 100%, "Split equally" button), current value + currency (multi-currency with FX rates to INR), acquisition (Purchased / Inherited / Gifted, from whom, value, date; not shown for bank accounts, loans to individuals, loans to companies and loans taken, which keep only the nominee; loans taken have no nominee either), nominee, notes, tags, links, value history, created / updated by. A loan's value is its outstanding amount. Admins can add custom categories (each with a 🗑️ delete icon, refused while any asset still uses it) with custom fields (text, number, currency, %, date, phone, email, link, dropdown, yes/no, last 4 digits).

### 5. Document vault

- Any number of documents per asset and per licence / passport: PDF, images, camera scan (with the system crop step), several photos combined into one PDF. 25 MB per file.
- Each document has a type (from the category's list), title, number, issue and expiry dates, notes, uploader and time.
- Encrypt every file on the device with AES-256-GCM before upload, using a per-household data key. The server stores only ciphertext at `<householdId>/<docId>`. Open through a 60-second signed URL and decrypt on the device.
- Viewer: PDF inline on web (an iframe), zoomable images, text files; "Open / Share" with a confirmation step. Edit document details; delete moves it to Recently deleted.
- "Missing documents" badges per asset, a Documents checklist screen, and a nominee-readiness checklist.

### 6. Emails

- Every add / update / delete / restore emails all members (minors through their guardians). Each email shows the old → new values and a deep link (`assetsvault://asset/<id>`), never full account or ID numbers, never document images.
- Group one person's edits: send once they have made no further edits for 45 seconds (always within 1 minute of the last change), and never hold a batch longer than 10 minutes. Background tick every 5 seconds, plus a flush when the app goes to the background.
- Survive restarts: rebuild unsent alerts from the activity log (each email records the activity ids it reports).
- Retry failed sends 3 times, then mark failed and show them to admins with a "Resend" button. Members can turn off update emails, but not delete alerts or the quarterly summary.
- Expiry reminders (licence, passport, insurance, PUC, documents) emailed 6, 3 and 1 month before, never duplicated.

### 7. Quarterly summary

- Runs at 09:00 IST on 1 Jan, 1 Apr, 1 Jul and 1 Oct (pg\_cron `30 3 1 1,4,7,10 *` UTC calling an Edge Function). Skip a household created after that run time.
- Lists assets and documents added and deleted last quarter, grouped by member and category, with values and who did it, oldest first. Shows family net worth and the change since last quarter.
- Send the email ONLY when at least one asset or document was added or deleted in that quarter. A quarter with no additions or deletions is saved in the app as "No changes this quarter" (with the net-worth snapshot) but nobody is emailed.
- Attach a PDF (`AssetsVault-2026-Q3.pdf`), email it to all members, keep past reports in the app, store a net-worth snapshot. Admins can "Run now" (a manual run does not count as the scheduled run).

### 8. Sign-in (simple, email code only)

- No password, PIN, lock screen or family passphrase. The only check is a 6-digit code emailed to the address entered (10-minute expiry, 5 attempts). A wrong code shows "Incorrect code".
- Real email even without Supabase: a Vercel function `api/send-code.ts` emails the code through Gmail (`GMAIL_USER` + `GMAIL_APP_PASSWORD`, a Google app password), Brevo (`BREVO_API_KEY` + `BREVO_FROM`, free, no domain needed) or Resend (`RESEND_API_KEY` + `RESEND_FROM`). When either is set, the app emails the code and never shows it on screen; the sign-in page says "Email sign-in". Only a fixed message with a 6-digit code, only from the site's own origin, at most 5 codes per address per 10 minutes. The demo family (@example.com) keeps its on-screen code.
- After the code: if the email belongs to exactly one family, open it straight away. If to several, list them. If to none, show "Create your family vault" with fresh details (your full name, relation as tap-to-pick chips: Self, Husband, Wife, Son, Daughter, Father, Mother, Brother, Sister, Other, default Husband; never a pre-filled text box, so typing can't produce "HusbandFather"; mobile, family name). The email is already verified.
- Second option: "Continue with Google". With Supabase and its Google provider switched on, use `signInWithOAuth` (web redirect; on phones `expo-web-browser` auth session + PKCE code exchange). In offline demo mode, and in cloud mode until the Google provider is actually switched on (check `GET /auth/v1/settings` → `external.google`, so the button never leads to Supabase's "provider is not enabled" error), show "Continue with Gmail" instead: accept only @gmail.com / @googlemail.com addresses and verify them with an emailed code.
- Privacy policy page at `public/privacy.html` (served as `/privacy.html`; static files bypass the SPA rewrite in `vercel.json`). Short and honest: what is stored, Google sign-in only receives name/email/account ID, documents encrypted on device (AES-256-GCM), RLS keeps families apart, nothing sold, Brevo for email, Supabase + Vercel hosting, export/delete choices, contact email. Google Cloud OAuth consent Branding uses the site as home page and this page as privacy policy link; both are required before the Google app can be published.
- Documents stay encrypted: generate a random secret at household creation, wrap the data key with it, and store it with the household record (`autoKey`, protected by RLS).
- The session survives reloads. "Log out" signs out and returns to the home page.

### 9. Home page before sign-in (follow the supplied design)

Palette: cream background #F8F3EB, card #FFFDF8, deep green #164A32 (primary), gold #B27A1F / #C08A2E (accent), warm tag chips #F1E6D2. Headings in a serif (Georgia on web and iOS, serif on Android); body in the system sans. Provide a matching dark theme.

1. Top bar: round green logo (white square outline with a gold dot), "AssetsVault" in serif, and a "Sign in" button on the right.
2. Hero, side by side on wide screens and stacked on phones: a "Private family vault" pill; the headline "Every asset your family owns. Every paper that proves it."; the line "Lands, homes, bank accounts, jewelry, lockers, policies, recorded per family member, with deeds and certificates stored safely beside them. Tracking only; no money ever moves."; buttons "Create your family vault", "Try the demo family" (offline mode only) and "Install the app" (when the browser offers it). On the right, the land illustration with a floating card: "Ancestral land ₹48,00,000", a two-colour bar "Ravi 50% / Lakshmi 50%", "✓ Sale deed & EC on file".
3. "18 kinds of assets, one vault" (count taken from the category list), with the line "Each category knows which papers matter, so AssetsVault can flag what's missing."
4. Four image cards in a 2 × 2 grid, each with category chips and its key papers: Real Estate & Land (Lands, Agricultural Lands, Apartments, Houses; Sale deed · Encumbrance · Patta); Valuables & Heirlooms (Jewelry, Diamonds, Antiques, Watches, Bank Lockers, Cash; Hallmark · Diamond certificate · Invoice · Locker agreement); Banking & Investments (Bank Accounts, Stock / Demat, Loans to Individuals, Loans to Companies; Passbook · CML · Promissory note); Mobility & Protection (Vehicles, Term, Life, Accidental Insurance; RC · Policy document · PUC). Use the illustrations from the design, embedded as data so they work offline.
5. Three feature tiles: "A tab for each member", "Document vault", "Family net worth".
6. Large desktop and office monitors (window 1500 px or wider): use more of the screen, not a narrow centre column. Everything adjusts to the window: content width about 84% of the window (up to 1900 px), headline about window width ÷ 30 (up to 84 px), section headings about 62% of the headline. The illustrations are only about 436 px wide, so never stretch them past about 500 px (the hero picture stays 500 px and the text column takes the extra width) so they stay as sharp as the original, slightly larger hero text, and the four image cards in one row of four. Phones and normal laptops keep the layout above, with no sideways scrolling.

### 10. Navigation on every signed-in page

- A top bar under the header on every page. It shows "🏠 Go back to main page" on the left and "🚪 Log out" on the right. On the main page itself it shows "Signed in as \<name> (\<email>)" and "Log out".
- "Go back to main page" returns from any depth (dismiss the whole stack, or replace with "/" after a fresh load) and switches to the Family tab. Only the focused page renders the bar, so there is exactly one of each button.
- Keep the header back arrow too. Main-page header icons: 🔍 search, 📬 mailbox (offline mode), ⚙️ settings.
- Add-asset screen: categories in a regular grid of identical tiles (2 columns on phones, up to 5 on wide screens). Each tile is 128 px tall, with the emoji in a 48 px round chip and the label on at most 2 lines, centred.
- Elderly-friendly: touch targets at least 46–52 px, body text 17 px, in-app confirmation dialogs (never `window.confirm`).

### 11. Sample data

- "Try the demo family" (offline mode) signs in as ravi@example.com to the "Kumar family" and seeds it the first time.
- Members: Ravi (Husband, admin), Lakshmi (Wife, admin), Arjun (Son, adult), Priya (Daughter, adult), Kiran (Son, minor, no email), Meera (Daughter, minor with email), Rohan (Son, minor).
- At least one asset in every category, including a joint 50/50 locker linked to the jewellery, an SBI account with an FD, a loan with a repayment, and a GIA-certified 0.90 ct F VS1 solitaire diamond ring for Lakshmi (₹4,50,000). an inherited Tanjore painting (Antiques, ₹2,63,000) with a valuation certificate and photo. Add sample PDF documents and photos (23 in total) plus licence and passport records.
- Show the newer features already in use: guided setup marked done with every kind ticked, a nominee (Venkat Rao, brother) with a 90-day inactivity check and where the papers are kept, and a monthly backup reminder whose last backup was 40 days ago (so "Time for a backup" shows).
- The family total must come to ₹3,10,00,000.
- An empty vault shows a "Load sample data" card on the Family tab that seeds the same data around the signed-in admin.

### 12. Other features

- Statement agent (🤖 "Statement agent" shortcut on the Family tab, admins only): reads statement emails from banks (SBI, HDFC, ICICI, Axis, Kotak, PNB, Bank of Baroda, Canara, Union, IDFC FIRST, Yes, IndusInd, India Post) and brokers / depositories (Zerodha, Groww, Upstox, Angel One, ICICI Direct, HDFC Securities, Kotak Securities, 5paisa, Motilal Oswal, CDSL / NSDL CAS). Find them in Gmail with the read-only scope (Google Identity Services token in the browser, never stored; search by sender domain + "statement / holdings / closing balance", last 120 days); forwarded emails are recognised by the bank name. Read the closing balance or holdings value, the last 4 digits / client ID / DP ID and the statement date from the email body and from text PDFs (pdf-lib content streams); never take an opening balance, a date or an account number as the balance; flag password-protected PDFs as "Enter the balance". Match: high = same institution AND same account number / client ID, medium = the only account at that institution, else the admin picks. Apply high matches automatically (switchable), the rest wait under "Needs you" with Update / Ignore (and a balance field for locked PDFs). Never read an email twice (keep only a SHA-256 hash of message ids), never let an older statement overwrite a newer one, keep only the extracted figures (mask account numbers in subjects to the last 4 digits). Every update goes through the normal asset update so all members are emailed. Offline demo mode reads a sample inbox for the demo family (SBI PDF, HDFC, Zerodha PDF, Groww, locked ICICI PDF, Kotak with no matching account, an older SBI statement, a promotion). Admins can also paste or upload a statement. Formats it must read (each is a test): summary tables with labels on one line and figures on the next (take the Closing column, not Opening); transaction tables with no summary (balance on the last dated row); ₹ / Rs. / INR, lakh and crore, "Cr" = credit on bank statements but crore on portfolio statements, "Dr" = negative, "Rs. 1,00,000/-"; dates like 31.10.2026, 31-Oct-26, October 31, 2026; broker wording such as "Account value", "Current value", "Portfolio value", "Consolidated portfolio valuation". Skip transaction alerts, OTPs, UPI/NEFT/IMPS messages and promotions (only real statements count).
- Easier to use (each one is an E2E check):
  - Guided setup (`/setup`, offered on the Family tab when an admin's vault has fewer than 3 assets): step 1 who is in the family (name, relation chips, child toggle, email, "Add this person"; admins only), step 2 tick the kinds of assets the family has, step 3 "Say it or snap a document" or "I will do it later". Save the ticked kinds; the Family tab shows a "Still to add" card with one chip per kind not yet recorded.
  - Quick add card at the top of Add asset: one sentence ("Gold chain 40 grams 22 carat worth 3 lakh for Lakshmi") is parsed on the device into category, owner, title, value (lakh / crore / k / million), weight, purity (k, kt, carat), metal, type, numbers and dates; a Speak button uses the browser's speech recognition when available. The form opens pre-filled with a note listing what was understood; nothing is saved until the user checks and saves.
  - Snap a document / Upload a PDF or photo: read PDF text on the device (pdf-lib / pdf.js) or OCR photos (Tesseract.js from a CDN), guess the category and document type (RC, policy, sale deed, patta, passbook, GIA / IGI report, bill), pre-fill the form, and attach the file to the asset on save with its number and dates.
  - Simple mode (Settings toggle): larger text and buttons, only Add asset, Say it, Snap a document and "Ask family for help" (opens an email to the other adults); extra shortcuts hidden.
  - Nominee hand-over (`/handover`, admins): nominees (name, relation, email), "Tell nominees if no admin opens the app for" Off / 60 / 90 / 180 days, where the pack and original papers are kept, a note. Record each admin opening; when the limit passes, email the nominees where the papers are (server cron in cloud mode). "Make hand-over pack" builds one self-contained HTML file (optionally with document copies) encrypted with AES-256-GCM from a passphrase (PBKDF2); it opens offline in any browser only with that passphrase.
  - Backup reminder (Settings: Off / Month / 3 months): the Family tab shows "Time for a backup" with a one-tap encrypted JSON backup; mark it done only when the file was actually saved or shared.
- AI help (✨ "AI-powered" label on Quick add and the Statement agent, and a "How AI helps" section on the home page with five tiles: Say it, Snap a document, Statement agent, AI you can trust, Built with AI; a "✨ AI fills in the forms for you" pill in the hero). Never use AI models from Chinese companies.
  - On-device (default, no key): Transformers.js (`@huggingface/transformers@3.0.2` loaded from jsDelivr at run time) with `Xenova/all-MiniLM-L6-v2` (Microsoft's MiniLM, sentence similarity; mean pooling, normalised). When the rules found no category, compare the text with a one-line description of each category (e.g. "Jewellery: gold or silver ornaments like bangles, chains, necklaces, earrings, rings"; custom categories use their label and field names); take the top one only if its cosine similarity is at least 0.2 and at least 0.04 ahead of the next. For a document with no document type, compare with that category's document types (at least 0.25, 0.04 ahead). (Zero-shot MNLI models such as MobileBERT, DistilBERT and DeBERTa-xsmall were tried and guessed wrong too often.) Start downloading the model when Add asset opens; don't make the person wait for the first download if the rules already understood a sentence; time out after 45 s.
  - Online (optional): a Vercel function `api/ai.ts` (GET = status, POST = task "asset" or "statement", zod-validated, same-site only, nothing stored). Use Claude (`claude-opus-5-5`, Anthropic SDK) when `ANTHROPIC_API_KEY` is set, else GitHub Models (`https://models.github.ai/inference/chat/completions`, default `openai/gpt-4.1-mini`, only `openai/`, `microsoft/`, `meta/` or `mistral-ai/` models allowed) when `GITHUB_MODELS_TOKEN` is set. The prompt gives the categories (ids, fields, dropdown options, document types), member names and today's date and asks for one JSON object. The service worker must never cache `/api/` answers.
  - Every AI answer is checked before it reaches a form: category must exist, owner must be a member, dropdown values must match an option, numbers and dates must parse, values 0 to 10^13; invalid values are dropped and the rules fill the gaps. The form shows "Understood by Claude (AI)", "Understood by AI (GitHub Models)" or "Understood by the on-device AI model".
  - Statement agent: when the rules can't read a statement (no balance or unknown institution) and online AI is on, ask it; accept only a known institution, a finite balance and a statement date not after the email's date. An AI-read balance is never applied automatically, even with auto-update on: cap its confidence at medium and start its note with "Read by AI: please check the figure before updating."
  - Settings > "AI help" toggle (stored per device) and a line saying which engine is in use.
- Recently deleted bin (30 days, restore; admins can purge). Optional second-admin approval for deleting assets above a value threshold or deleting a member.
- Full activity log per member and for the family. Reassign an asset to another member.
- Reminders screen (premiums, locker rent, loan dues, insurance / PUC, licence, passport, document expiry). Global search across assets, documents and document numbers, excluding sensitive fields.
- Transfers (head of household / admins only): on every asset a "Transfer to another member" card (member chips, confirm) gives the whole asset to that member at 100%, keeping details, documents and history; on every member page "Transfer all of X's assets" moves everything that member owns to another member in one step (`transferAssets(from, to, assetIds?)`: the receiver takes over the giver's share, merged if they were already joint owners). Each transfer is logged and emailed to all members like any update.
- Settings (four tabs: You, Household, Security, Data): family base currency (chips) and FX rates for every currency in use, approval threshold in the base currency, language (10 languages, per member), light / dark / system theme, a security summary, privacy note (DPDP Act 2023), export my data, delete local data, log out.
- Security: screenshots blocked on Android, app-switcher blur on iOS, only the last 4 digits of bank accounts stored, IDs masked.

### 12b. Improvements from the Dec 1, 2026 review (24 items; each has a unit or E2E test)

1. Debts: the "Loans Taken (Debts)" category counts as negative. Net worth = owned − owed (shown as "Owned − owed" on the Family tab, a red Debts card, debts shown as negative amounts). A debt can be linked to the asset it is secured against; that asset shows "Loans against it" and "your equity".
2. Net worth over time: a line chart (last 12 months) on the Family tab, each member tab and Reports, rebuilt from each asset's value history, creation and deletion dates; "change since the end of last quarter" on the net worth card.
3. Allocation: one stacked bar by group (Property; Gold & valuables; Bank, stocks & cash; Money lent; Vehicles & other) with percentages.
4. Value freshness: "Value as of <date> (N days ago)" on every asset, a "Still right" button after 30 days, and gain since acquisition (amount, %, per year).
5. Gold, silver, platinum and diamond rates (Settings > Household): per gram / per carat in the family currency, typed in or "Get today's spot prices" (free currency API on jsDelivr with a mirror; never a key). Jewellery value = weight × purity (24K = 1, 22K = 0.916, 18K = 0.75, 14K = 0.585) × rate; diamonds = carats × rate (natural or lab-grown). The asset form and page show "At today's rate … Use this value"; "Save rates and re-value jewellery" updates every piece in one step (emailed as one grouped change).
6. Live exchange rates: "Get today's exchange rates" fills every currency in use and shows when and from where.
7. Daily digest: each member can group additions and edits into one email a day; deletes and the quarterly summary still come at once.
8. Custom reminders: title, date, repeat none / monthly / yearly, for whom, notes. Every reminder has Done, Snooze a week and Add to calendar (.ics with a yearly / monthly rule and a 7-day alarm). Documents with an expiry date are emailed one month before.
9. Documents checklist: per-member filter, progress bars, "Fully documented: X of Y" on each member tab, and "Not needed" (with Undo) for a missing document that doesn't apply; bills are not expected for inherited or gifted items.
10. Searchable documents: "Read the dates and number for me" on Add document (PDF text or on-device OCR) fills the number, issue and expiry dates, and the text is stored encrypted with the household key so Search finds words inside documents and shows a snippet; "Make searchable" on older documents. Search also has "Only incomplete" and saved searches.
11. Share securely: an admin shares one asset or document with a lawyer, bank or buyer for 1–30 days with a passcode. The page is sealed (PBKDF2 + AES-GCM) in the browser, uploaded to private storage and opened through a signed link with `share.html#u=…`; sensitive fields and full account numbers are never included. "Stop sharing" revokes it.
12. Net worth statement (Exports and the Family tab): a PDF for a visa, loan or tender with assets and liabilities tables, totals and a declaration, for one member or the whole family.
13. 2-step sign-in (Settings > Security): an authenticator app code (TOTP) after the email code, through Supabase MFA; the server refuses all family data until the second step is done (restrictive RLS policies needing `aal2` when a verified factor exists, migration `20261201000000_mfa_required.sql`).
14. Device lock: Face ID / fingerprint / Windows Hello (WebAuthn platform authenticator on the web, expo-local-authentication on phones) to open the app; a list of devices that opened the vault with "Forget", and "Sign out on all other devices".
15. View-only members and hidden amounts: an admin can make an adult view-only (no add, edit or delete) and hide values from them (amounts show as ••••).
16. Nominee hand-over: warnings to the admins 30, 14, 7 and 1 day before the nominees are told; "Pause 30 / 90 / 180 days" while travelling (days away don't count); per-nominee scope (Property, Gold & valuables, Bank & stocks, Money lent, Vehicles & other, Debts) and a pack made for one nominee that shows only their part.
17. Ready-made templates (Custom categories and setup): Construction site flats (builders), Layout plots (landowners) and Jewellery stock (jewellers), each with a status (Unsold / Booked / Sold or In stock / Reserved / Sold). "Add many at once" creates up to 200 units ("Flat {n}" from 101 to 120). The Family tab shows a stock summary: how many are left per site, layout or counter, and their value.
18. Jewellery photo gallery: every photo of jewellery, watches, diamonds and antiques in one grid, decrypted on the device, filtered by member and category.
19. "What describes you best?" in guided setup (a family, just me, my jewellery, builder, landowner, jeweller) ticks the right kinds and adds the matching template.
20. Faster entry: "Save and add another like this" keeps the category, owners and shared fields.
21. Statements by share: the installed web app is a share target, so on Android "Share → AssetsVault" from Gmail or a bank app puts the text in the statement agent. (A forward-to email address needs a mail domain and is left for later.)
22. Big screens (1100 px and wider): the Family tab uses two columns.
23. Long lists: member tabs group assets under collapsible category headers with totals, plus "Collapse all / Expand all"; kinds with no value yet are folded under "+ N with no value".
24. Small fixes: Settings split into You / Household / Security / Data tabs; the activity log reads "moved" / "restored" (no more "reassignd") and has member, type and date filters; "Dev mailbox" renamed "Sample emails"; "1 doc" / "2 docs"; the delete button on a document is a 🗑 icon; the net worth card hides the quarter change when there was nothing last quarter.

### 13. Exports and imports

- PDF statement, Excel (Summary sheet, one sheet per category, Members sheet), CSV (safe against formula injection), JSON backup (optionally passphrase-encrypted, includes the documents), and a ZIP of all documents as `Member/Category/Asset/…` with a Joint folder and INDEX.csv. Per member, per category or the whole family.
- Import a JSON backup into the same or a different household (remap ids), and import assets from an Excel template.

### 14. Installable web app (PWA)

- After `expo export --platform web`, run a script that adds `manifest.webmanifest` (name, standalone, theme #164A32, 192 / 512 / maskable icons), a service worker that pre-caches every built file and serves the app shell for any page offline, and `404.html` for deep links. Support a base path from `experiments.baseUrl`.
- Show "Install the app" when the browser fires `beforeinstallprompt`, and an iPhone hint (Share > Add to Home Screen). In offline mode all data stays in that device's browser storage.

### 15. Desktop app (Windows installer)

- `desktop/`: an Electron wrapper that serves the exported web build from a privileged `app://` scheme (index.html fallback for deep links), single instance, external links open in the browser.
- The desktop app works the same as the website: build the web export with the same `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` as the live site (from a git-ignored `.env.local`, never committed), so it signs in with the emailed code or Google and opens the same cloud vault as the website and the phone. The shell forwards `app://assetsvault/api/*` to the live site's `/api/*` (family emails, AI help) from the main process, so no cross-site request is needed; emails sent from the app link to the website.
- Google sign-in in the desktop app: Supabase, Google's sign-in and consent pages load inside the app window (user agent without "Electron", so Google accepts it); the app asks Supabase to return to the live site's address, and the shell catches that redirect (`?code=…`) and loads `app://assetsvault/?code=…` instead, so no extra redirect URL is needed in Supabase.
- Menu AssetsVault > "Open data saved on this computer (before the cloud)" opens `app://assetsvault/?local=1` (the offline vault this app kept before the move, to back up and then restore into the cloud vault after signing in); "Open cloud vault (sign in)" goes back. A top-level "Open web app" menu button (and the same item under AssetsVault) opens https://assetsvault.vercel.app in the normal browser. The installer is per user only (`SetShellVarContext current`, `%LOCALAPPDATA%\Programs\AssetsVault`, HKCU keys, no admin rights, nothing machine-wide).
- A Windows setup file built with NSIS (`installer.nsi`, built natively with `makensis`, no Wine needed): welcome, licence, choose folder, install per user (no admin rights), desktop and Start-menu shortcuts, "Open AssetsVault now" on the finish page, an uninstaller listed in Settings > Apps. Publish it as a GitHub Release asset.

### 16. Supabase

- Migration `20261201000000_mfa_required.sql`: `public.mfa_ok()` and a restrictive `*_mfa` policy on every table and on storage, so a member who turned on 2-step sign-in sees nothing until the second step (aal2). Run it in the Supabase SQL editor.
- Migration `20261214000000_keepalive.sql`: the keep-alive heartbeat (`public.keepalive` table + `public.keepalive_ping()`, see the keep-alive item below). Run it in the Supabase SQL editor.
- Tables `households` and `household_access`, plus `members`, `assets`, `documents`, `identities`, `activity`, `emails`, `reports`, `approvals`, `categories`, each `(id, household_id, data jsonb)`.
- Security-definer helpers: `current_email`, `is_household_member`, `current_member_id`, `is_household_admin`, `can_write_asset`. A `create_household` RPC that inserts the household, the access row and the first admin.
- RLS on every table and on the storage bucket so no family can read or write another family's rows or files. Edge Function `quarterly-summary`.
- Writes must match the RLS policies exactly. `household_access` has insert and delete policies but no update policy, so grant access with `upsert(..., { onConflict: 'household_id,email', ignoreDuplicates: true })` (ON CONFLICT DO NOTHING), and only when a member's email or minor/adult role actually changes; a plain upsert fails with "new row violates row-level security policy (USING expression) for table household_access" on every profile save. Only admins may INSERT members, and an upsert is checked as an insert, so `SupabaseBackend.upsertMany('members')` saves existing members with a plain UPDATE and inserts only new ones (otherwise adults cannot edit their own profile or device list). Adults cannot change their own sign-in email (an admin does); guardians add a child's assets, documents and ID details but only admins or the person edit the profile and email-alert switches. Switches that save at once show the error in a toast instead of failing silently.
- `api/send-email` (POST, same-site only): checks the caller's Supabase token (`/auth/v1/user`), reads the allowed recipients from `household_access` with that token (so RLS limits it to the caller's own family), drops @example.com/.org/.net demo addresses, caps 200 emails per user per hour, then sends. GET returns `{enabled}`. Call `fetch` bound (`(i, o) => fetch(i, o)`), never as a stored method, or browsers throw "Illegal invocation".
- Supabase Auth email OTP: 6-digit code, 3600 s expiry, custom SMTP through Brevo (smtp-relay.brevo.com:587, sender address in lowercase), templates "Magic link or OTP" and "Confirm sign up" both titled "Your AssetsVault sign-in code" showing `{{ .Token }}`.
- Vercel: `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (type Config, not Secret) on Production and Preview. Test on a Preview deployment first (second family must see 0 rows/files of the first; wiped browser restores everything) before turning them on for Production.
- Keep the free Supabase project from pausing (it pauses when it gets too little real database activity in 7 days; Supabase says a few database requests a day is enough, and a refused anonymous read is NOT enough: that is how the project paused in Dec 2026). Migration `20261214000000_keepalive.sql` adds a one-row table `public.keepalive (id=1, pinged_at, pings)` with RLS on, no policies and no grants for anon/authenticated, plus `public.keepalive_ping()` (SECURITY DEFINER, upserts the row with `pinged_at = now()`, `pings + 1`, returns `pinged_at`; execute granted to anon and authenticated). GitHub Actions `supabase-keepalive.yml` (cron `17 6,18 * * *`, twice a day, plus manual run) uses the anon/publishable key from secret `SUPABASE_ANON_KEY` (URL from variable `SUPABASE_URL`, default the project URL; send `Authorization: Bearer` only for a legacy `eyJ…` key, a `sb_publishable_…` key goes only in `apikey`), every curl with 3 retries: 1) `POST /rest/v1/rpc/keepalive_ping` must answer 200 (a 404 PGRST202 only warns that the migration is not applied yet); 2) `GET /rest/v1/households?select=id&limit=1` accepts 200 or Postgres "permission denied" 42501; 3) `GET /auth/v1/settings` must answer 200. "Could not resolve host" (HTTP 000) means the project is paused: the error says to Restore it in the dashboard. It never prints the key, re-enables both scheduled workflows through the API (even after a failure) so GitHub's 60-day inactivity rule doesn't switch them off, and on any failure sends an ALERT email at once through Brevo (secrets `BREVO_API_KEY`, `REMINDER_EMAIL` as sender and recipient) with the restore steps and the run link. `supabase-reminder.yml` runs daily but only sends on every 6th day (days since 1970 divisible by 6, or a manual run): a plain-text Brevo email listing the last 4 keep-alive runs (read with the job token, `actions: read`), subject starting "ALERT" if the latest run failed, saying to check the Supabase dashboard and the latest keep-alive run.
- Moving to the cloud: data a browser saved in offline mode stays reachable at `/?local=1` (forces the offline backend), so it can be backed up there and restored into the cloud vault after signing in.

### 17. Tests (run every phase; the full suite at least 5 times at the end)

- Jest unit and acceptance tests on `src/core` with a simulated clock and devices. Open the exports with real tools: `pdftotext` / `pdfinfo`, Python `openpyxl`, `unzip -t`.
- RLS tests on a throw-away Postgres 16 with auth and storage stubs.
- Cloud CRUD test (`tests/cloud-crud.test.ts`, `tests/support/pgCloud.ts`): starts a throw-away Postgres with the real migrations and runs the whole `VaultService` through a backend that sends the same SQL as supabase-js / PostgREST (as the `authenticated` role with the user's JWT claims). As admin, adult, guardian and second admin it adds, edits and deletes every member field and switch, every asset category, documents, ID details, custom and template categories, reminders, settings, transfers, approvals and Recently deleted, and fails on any database error or silent no-op.
- Browser end-to-end tests (Playwright, phone-sized 412 × 915) against the exported web build. Cover the home page design, demo sign-in, member tabs and totals, AC1–AC7 below, the main-page and Log out buttons on every page, identical category tiles (19), a 360 px phone check with no sideways scrolling, switching language and currency and back (Hindi and Spanish screens and forms, with no untranslated labels), guided setup, quick add from one sentence, the AI path with a stand-in AI server (Playwright route) and the AI labels, an RC PDF pre-filling the form and being attached, simple mode, the sealed hand-over pack opening only with the right passphrase, transfers by the head of household, sign-in by code (wrong code rejected), Gmail sign-up with the sample-data card, offline reload with data intact, and no uncaught page errors.
- `scripts/test-all.sh N` runs type-check, Jest, RLS, web build and E2E N times and writes `test-results/summary.md`.

### 18. Acceptance criteria

1. Adding a member creates their tab at once; adding an asset updates the family total at once; a 60 / 40 joint asset is counted once.
2. For every category: add, view and delete several documents. Files are encrypted at rest; a sample PDF opens in the viewer.
3. Add, edit and delete email all members; bulk edits are grouped into one email; an edit arrives within 1 minute with no manual step.
4. A deleted asset appears in Recently deleted and can be restored.
5. The quarterly job emails a PDF report; a manual run works.
6. The PDF opens in a PDF reader, the Excel file has one sheet per category, and the ZIP contains every document.
7. Members' data is isolated by RLS; one family can never see another's.

### 19. Deliverables

Source code, the Windows installer, README (run, go live with Supabase / Resend / Google, tests, known limits), the test summary, and a hosted web preview with the demo family.

### 20. Build order (do one phase at a time; run the tests after each)

1. Project setup: Expo + TypeScript strict, Expo Router, Jest, the `Backend` interface and `MemoryBackend`, the categories file, sample data.
2. Core service: households, members and roles, assets with joint ownership, documents (encrypted), identities, activity log, Recently deleted, transfers, currency and language settings. Unit tests for every rule.
3. Emails: grouped change alerts, expiry reminders, quarterly summary (only when something was added or deleted) with the PDF. Tests with a simulated clock.
4. Screens: home page from the design, sign-in by emailed code and Gmail, main page with tabs, member pages, asset add / view / edit with documents, the top bar on every page, settings, search, reminders, checklists, reports, exports and imports, the Sample emails screen.
5. Statement agent: parser, matcher, Gmail reader, demo inbox, the agent screen, and its format tests.
6. Supabase: migrations with RLS, storage policies, Edge Functions, cron; RLS tests on a throw-away Postgres.
7. Installable web app (PWA) and the browser end-to-end tests at phone size (412 × 915) plus a 360 px check.
8. Desktop app and the Windows installer (section 15).
9. Run `scripts/test-all.sh 5`; all five runs must pass. Save the summary as `docs/test-summary.md`.

### 21. Publish and hand over

- GitHub: push to a public repository (`main`). Add `vercel.json` so Vercel runs `npm ci` and `npm run build:web` and serves `dist/` with every route falling back to `index.html`. Import the repository in Vercel; every push to `main` deploys. Check that the live link opens properly on a phone (no sideways scrolling, mobile viewport tag). Do not connect a custom domain until the owner says so.
- Windows installer: build `AssetsVault-Setup-<version>.exe` and attach it to a GitHub Release (tag `v1.0.0`) so the README can link to `releases/latest/download/AssetsVault-Setup-1.0.0.exe`. Mention that it is not code-signed (SmartScreen: More info > Run anyway).
- README: what the app is, the file map, every feature, how to run it, go live with Supabase / Resend / Google, the desktop installer, publishing, tests, known limits.
- Two PowerPoint decks built from real screenshots (phone 400 × 860 and desktop 1440 × 900): a mobile deck (about 26 slides) and a desktop deck (about 29 slides). Cover the problem, what the app does and does not do, the home page, sign-in, family and member tabs, the 18 categories (incl. Diamonds and Antiques), the document vault, emails, transfers, checklists and reminders, reports / exports / search, languages and currency, the easier-to-use features (setup, say or snap, simple mode, nominee hand-over, backup reminder), the Windows app, privacy, the statement agent (3–4 slides), how AI is used (which model, which maker, what it does, what it may not do), how it is built, the test results, and next steps. Export each as PDF too.
- A demo video under 5 minutes (use close to the full 5 minutes, about 4:58) with voice-over and on-screen captions, recorded from the real app: open with the problem it solves (family wealth scattered across papers, accounts and people, so a family is left searching when something happens), then what the app is and that it is for any family anywhere, where it runs (web, phone, Windows installer creating its own desktop app), then every feature (member tabs, minors, 18 categories incl. Antiques, documents, loans, transfers by the head of household, change emails, checklists and nominee readiness, reminders and the quarterly rule, exports, search / restore / activity, 10 languages on every screen, family currency), then the easier-to-use features on a phone (3-step setup, one sentence fills the form, snapping a document, simple mode, nominee hand-over, backup reminder), then the statement agent, then a clear AI segment (each AI feature, the model and its maker, and that AI never changes a figure without the person's OK), then what's next (live Supabase and email, native phone apps, code signing, more statement formats), ending with a concluding statement. Provide the mp4 for uploading to Loom and a timed script for recording it in your own voice.
- Docs: this prompt, a Lovable version of it, and a publish-and-Loom guide.
- Product plan: a short plan document (problem, users, features, AI, architecture, security, scope, status, roadmap, success measures as pilot targets, risks) exported as PDF and Word to `docs/AssetsVault-Plan.pdf` / `.docx`.
- Launch: upload the mp4 to Loom (public, "anyone with the link") and put that link in the README, guides, this prompt, the plan and the final slide of both decks. Write a LinkedIn launch post ("AssetsVault is live!": the problem, what it does, AI-powered with the model named, for any family anywhere, private by design, phone / web / Windows, the live link and the Loom link, thanks to the course that taught the AI skills, hashtags) and a short "anything else the judges should know" paragraph. Keep every claim true: say which features still need keys (live email, live database) rather than implying they already send.
