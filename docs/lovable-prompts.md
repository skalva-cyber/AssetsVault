# AssetsVault Lovable prompts

Nov 28, 2026 · Srinivas Kalva

## How to use

Paste the four prompts into Lovable one at a time, in order. Wait for each to finish and check the preview before pasting the next. Each prompt sits in a box with a copy button.

- Before prompt 2, connect Supabase in Lovable (the green Supabase button) so it can create the tables, sign-in and file storage.
- When prompt 1 runs, attach your two home page design screenshots in the Lovable chat so it can match them.
- Lovable makes a web app (React + Supabase). It works on phones and computers in the browser, and each family's data is kept in your Supabase project. It does not make Android or iPhone store apps.
- Email alerts need a Resend account. Lovable will ask for the Resend API key during prompt 4.

## Prompt 1: app, rules, look and home page

```text
Build "AssetsVault", a private web app (mobile-first, works on phones and desktops) where any family, anywhere in the world, records every asset it owns, with copies of every document that proves ownership. Use React + TypeScript + Tailwind + shadcn/ui, React Router, and Supabase (I will connect it in the next step). Default conventions (sample family is Indian): INR with Indian digit grouping (₹3,10,00,000), dates DD-MM-YYYY, times in IST; each family can pick its own base currency (15 currencies) and each member one of 10 languages (English, Hindi, Telugu, Tamil, Kannada, Spanish, French, German, Portuguese, Chinese). Include an Antiques category, and let admins transfer one asset, or all of a member's assets, to another member in one step.

FIXED RULES (never break):
- Tracking only. No trading, payments, transfers or money movement of any kind.
- Financial assets only. No emergency contacts, doctors or medical information anywhere.
- Every asset and every driving licence / passport record can hold any number of documents (PDF, images, phone camera photos).
- Every add, update or delete emails ALL family members, plus a quarterly summary email.
- One tab per family member plus a consolidated "Family" tab.
- Store each member's driving licence and passport details with copies and expiry dates.

DESIGN SYSTEM (match the attached screenshots):
- Colours: background cream #F8F3EB, cards #FFFDF8 with border #E7DDCD, deep green #164A32 (primary buttons, logo), gold #B27A1F / #C08A2E (accent, prices), tag chips #F1E6D2 with text #3A3226, muted text #5A6359. Also a matching dark theme.
- Headings in a serif (Fraunces or Georgia); body in Inter. Rounded cards (16-24px radius), soft shadows only on floating cards.
- Elderly-friendly: buttons and tap targets at least 48px tall, body text 17px, plain labels.
- Logo: green circle with a white rounded-square outline and a small gold dot in the middle, next to "AssetsVault" in serif.

HOME PAGE (public, before sign-in), exactly like the screenshots:
1. Top bar: logo + "AssetsVault" on the left, "Sign in" outline button on the right.
2. Hero (two columns on desktop, stacked on phones): a gold pill "Private family vault"; big serif headline "Every asset your family owns. Every paper that proves it."; text "Lands, homes, bank accounts, jewelry, lockers, policies, recorded per family member, with deeds and certificates stored safely beside them. Tracking only; no money ever moves."; buttons "Create your family vault" (green) and "Try the demo family" (outline). On the right, the land illustration in a rounded card, with a floating white card: "Ancestral land" and "₹48,00,000" in gold, a two-colour bar (green 50% / gold 50%) labelled "Ravi 50%" and "Lakshmi 50%", and "✓ Sale deed & EC on file".
3. Heading "19 kinds of assets, one vault" (the number is the length of the built-in category list) and "Each category knows which papers matter, so AssetsVault can flag what's missing."
4. Four image cards in a 2x2 grid (one column on phones), each with an illustration, a serif title, category chips and a line of key papers:
   - Real Estate & Land: Lands, Agricultural Lands, Apartments, Houses. Papers: Sale deed · Encumbrance · Patta
   - Valuables & Heirlooms: Jewelry, Diamonds, Watches, Bank Lockers, Cash. Papers: Hallmark · Diamond certificate · Invoice · Locker agreement
   - Banking & Investments: Bank Accounts, Stock / Demat, Loans to Individuals, Loans to Companies. Papers: Passbook · CML · Promissory note
   - Mobility & Protection: Vehicles, Term Insurance, Life Insurance, Accidental Insurance. Papers: RC · Policy document · PUC
   Use the illustrations from my screenshots (crop them), or generate similar soft 3D-style illustrations: a floating island with land, a house and an apartment; a gold bar, diamond ring and gold watch; a bank building with a rising gold chart; a green car with a shield and a vault door.
5. Three feature tiles with simple line icons: "A tab for each member" (Husband, wife, children, parents. Joint assets split by ownership share.), "Document vault" (Deeds, passbooks, RCs and policies stored privately; missing papers flagged.), "Family net worth" (One consolidated view, joint assets counted once.).
6. Footer line: "Tracking only. No trading, payments or money movement."

For now, make "Sign in" and "Create your family vault" open a placeholder sign-in page; the next prompt adds real sign-in.
```

## Prompt 2: database, sign-in, members and tabs

```text
Now use the connected Supabase project.

DATABASE (create migrations with Row Level Security on EVERY table):
- households (id, name, created_at, settings jsonb: base_currency 'INR', fx_rates, second_admin_threshold, theme, last_quarterly_run, net_worth_snapshots)
- members (id, household_id, name, relation, role 'admin'|'adult'|'minor', dob, email, mobile, pan, aadhaar, guardian_ids uuid[], can_view_member_ids uuid[], email_updates boolean default true, created_at, updated_at, deleted_at)
- assets, documents, identities (driving licence / passport), activity, emails, reports, approvals, custom_categories (columns in the next prompts)
- Helper SQL functions (security definer): is_household_member(hh), is_household_admin(hh), current_member_id(hh), using auth.jwt() email matched to members.email.
- RLS: a signed-in user can only read and write rows of households where their email is an active member. Admins can write everything in their household; adults can write only their own assets (or their wards'). No family can ever see another family's data. Write a SQL test that proves this.
- RPC create_household(name, admin_name, relation, mobile) that creates the household and the caller as the first admin in one transaction.

SIGN-IN (simple, no passwords or PINs):
- Sign-in page with two options: (1) "Email me a code": Supabase email OTP, 6-digit code, 10-minute expiry; a wrong code shows "Incorrect code". (2) "Continue with Google" using Supabase Google OAuth (I will add the Google keys in Supabase).
- After sign-in: if the email belongs to exactly one family, open it; if several, let them choose; if none, show "Create your family vault" with fresh details: full name, relation (e.g. Husband, Wife), mobile (optional), family name. The email is already verified.
- Keep the session across reloads. A "Back to home page" link on the sign-in page.

SIGNED-IN LAYOUT (every page):
- A top bar under the header with a green pill button "🏠 Go back to main page" on the left and a red-outlined "🚪 Log out" button on the right. On the main page itself, show "Signed in as <name> (<email>)" instead of the main-page button. "Go back to main page" always returns to the main page with the Family tab selected. Log out returns to the public home page.
- Header on the main page: family name in serif, icons for Search, Settings.

MAIN PAGE:
- A horizontal row of pill tabs: "👪 Family" first, then one tab per member, then "+ Member" (admins only). Tap or swipe to switch. Adding a member creates their tab immediately.
- Family tab: big consolidated net worth (joint assets counted once, split by ownership %, insurance cover shown separately and NOT counted), bars by member and by category, "Coming up" reminders, an "Add asset" button, and shortcut buttons: Documents checklist, Reminders, Export / Import, Quarterly reports, Recently deleted, Activity log.
- Member tab: member total, licence and passport cards (number masked to last 4, expiry badge, "Copies saved" or "Copies missing"), assets grouped by category with a docs-count badge and "Missing: …" badge, "Add asset for <name>", and that member's activity.

MEMBERS:
- Add / edit member: name, relation, role, dob, email (required for adults and admins), mobile, PAN, Aadhaar (masked). Minors have no login; their emails go to guardians (default: the admins). At least one admin must remain. Deleting a member requires reassigning their assets first.
- Licence and passport: number, issued by (RTO / place), vehicle classes, passport file number, issue date, expiry date, and copies (front / back / first page / last page).
```

## Prompt 3: categories, assets and document vault

```text
Add assets and the document vault.

CATEGORIES (17 built in; keep them in one config file; each has fields, document types and "recommended documents" used for the Missing badge):
- Lands, Apartments, Houses, Agricultural Lands: address, survey / door no., area + unit, map link, registration no. Recommended: Sale deed, Encumbrance certificate, Patta / Khata (agri land also Chitta / Adangal / 7-12 extract), Property tax receipt for homes.
- Stock / Demat Accounts: broker, client ID, DP ID, login link. Recommended: CML / Holding statement.
- Bank Accounts: bank, branch, account type, LAST 4 DIGITS ONLY, IFSC, net-banking link, FD / RD sub-items with amount and maturity date. Recommended: Passbook / Statement.
- Cash Balance: location, last updated.
- Loans Given to Individuals: borrower, address, phone, principal, loan date, interest % per year, due date, repayments list; value = outstanding. Recommended: Promissory note.
- Loans Given to Companies: company, contact person, phone, principal, interest %, due date, terms. Recommended: Loan agreement.
- Jewelry: type, metal, weight (g), purity, shop. Recommended: Photo, Bill / Invoice.
- Diamonds: item (loose stone, solitaire ring, ring, necklace, earrings, bracelet, pendant, nose pin), total carat, number of stones, shape, cut, colour (D to K), clarity (FL to I1), natural or lab-grown, certified by (GIA / IGI / HRD / SGL / not certified), certificate number (sensitive), set in (metal), shop. Recommended: Diamond grading certificate, Bill / Invoice.
- Watches: brand, model, serial (sensitive), shop. Recommended: Photo, Warranty card.
- Bank Lockers: bank, branch, locker no., key holder, annual rent, renewal date; link to the jewellery / diamonds kept inside. Recommended: Locker agreement.
- Vehicles: type, make / model, registration no., insurance expiry, PUC expiry. Recommended: RC, Insurance policy.
- Term Insurance, Accidental Insurance, Life Insurance: insurer, policy no., insured member, sum assured, premium, frequency, next premium date, start and maturity dates. Recommended: Policy document.
- Admins can add custom categories with custom fields (text, number, currency, %, date, phone, email, link, dropdown, yes/no).

ADD-ASSET SCREEN: a grid of IDENTICAL tiles (2 columns on phones, up to 5 on desktop). Every tile has the same height (about 128px), the emoji icon inside a 48px round beige badge, and the label centred on at most 2 lines. Then the form.

ASSET FIELDS (all categories): title, owners with % (must total 100%, a "Split equally" button for joint ownership), current value + currency (INR default; other currencies converted with FX rates from Settings), acquisition (Purchased / Inherited / Gifted, from whom, value, date), nominee, notes, tags, links, value history. Asset page shows all details, documents, value history and activity, with Edit, Reassign to another member, and Delete. Delete moves it to "Recently deleted" (restore within 30 days; admins can purge). Optional: deleting an asset above a value threshold needs a second admin to approve.

DOCUMENT VAULT (hard requirement):
- On every asset and every licence / passport: "Add document / photo / scan" with upload of PDFs and images, phone camera capture, and combining several photos into one PDF. 25 MB per file. Fields: document type (from the category), title, document number, issue date, expiry date, notes.
- Store files in a PRIVATE Supabase Storage bucket at <household_id>/<document_id>, with storage RLS so only that family can read them. Open files through short-lived (60 second) signed URLs. Encrypt files in the browser with AES-256-GCM before upload (Web Crypto), using a per-family key stored in the households row.
- Viewer: PDFs inline, images with zoom, download / share with a confirmation dialog. Delete goes to Recently deleted.
- Show "Missing: <doc>" badges, a Documents checklist page (every asset and ID with what is missing), and a nominee readiness checklist.

Use in-app confirmation dialogs (never the browser's confirm()).
```

## Prompt 4: emails, reports, exports, sample data and checks

```text
Finish the app.

EMAILS (Supabase Edge Function "send-email" using Resend; ask me for RESEND_API_KEY and the sender address):
- Log every add / update / delete / restore of an asset, document, licence / passport or member in an activity table (who, when, what, old -> new values, value in INR).
- Email ALL family members (minors through their guardians). Show old -> new values and a link to the item. Never include full account / ID numbers or document images.
- Group one person's edits: send once they have made no further changes for 45 seconds, so it always arrives within 1 minute, and never hold a batch longer than 10 minutes. Do this server-side (pg_cron every minute) so it works even if the browser is closed.
- Retry failed sends 3 times, then show them to admins with a "Resend" button. Members can turn off update emails, but NOT delete alerts or the quarterly summary.
- Expiry reminders for licence, passport, insurance, PUC and documents at 6, 3 and 1 month before (never sent twice).

QUARTERLY SUMMARY (Edge Function "quarterly-summary" + pg_cron '30 3 1 1,4,7,10 *' = 09:00 IST on 1 Jan / Apr / Jul / Oct):
- Assets and documents added and deleted last quarter, grouped by member and category, with values and who did it; family net worth and change since last quarter. Send the email ONLY if something was added or deleted that quarter; otherwise just save the report in the app as "No changes this quarter" and email nobody.
- Attach a PDF (AssetsVault-2026-Q3.pdf), email it to all members, keep past reports on a "Quarterly reports" page, and let admins "Run now". Skip families created after the run time.

STATEMENT AGENT (admins only, a "Statement agent" page linked from the Family tab):
- reads statement emails from banks (SBI, HDFC, ICICI, Axis, Kotak, PNB, Bank of Baroda, Canara, Union, IDFC FIRST, Yes, IndusInd, India Post) and brokers / depositories (Zerodha, Groww, Upstox, Angel One, ICICI Direct, HDFC Securities, Kotak Securities, 5paisa, Motilal Oswal, CDSL / NSDL CAS). Find them in Gmail with the read-only scope (Google Identity Services token in the browser, never stored; search by sender domain + "statement / holdings / closing balance", last 120 days); forwarded emails are recognised by the bank name. Read the closing balance or holdings value, the last 4 digits / client ID / DP ID and the statement date from the email body and from text PDFs (pdf-lib content streams); never take an opening balance, a date or an account number as the balance; flag password-protected PDFs as "Enter the balance". Match: high = same institution AND same account number / client ID, medium = the only account at that institution, else the admin picks. Apply high matches automatically (switchable), the rest wait under "Needs you" with Update / Ignore (and a balance field for locked PDFs). Never read an email twice (keep only a SHA-256 hash of message ids), never let an older statement overwrite a newer one, keep only the extracted figures (mask account numbers in subjects to the last 4 digits). Every update goes through the normal asset update so all members are emailed. Offline demo mode reads a sample inbox for the demo family (SBI PDF, HDFC, Zerodha PDF, Groww, locked ICICI PDF, Kotak with no matching account, an older SBI statement, a promotion). Admins can also paste or upload a statement.
- Ask me for the Google OAuth client ID (VITE_GOOGLE_CLIENT_ID) and use Google Identity Services in the browser for the gmail.readonly token.

OTHER PAGES:
- Reminders (premiums, locker rent, loan dues, insurance / PUC, licence, passport, document expiry), Search (assets, documents, document numbers; never sensitive fields), Activity log (family and per member), Recently deleted.
- Settings: FX rates, second-admin threshold, theme (light / dark / system), language for EVERY screen, form, field and option (English, Hindi, Telugu, Tamil, Kannada, Spanish, French, German, Portuguese, Chinese; also a picker on the home page), privacy note (DPDP Act 2023: data used only to track the family's assets), Export my data, Log out.

EASIER TO USE:
- Guided setup (`/setup`, offered on the Family tab when an admin's vault has fewer than 3 assets): step 1 who is in the family (name, relation chips, child toggle, email, "Add this person"), step 2 tick the kinds of assets the family has, step 3 "Say it or snap a document" or "I will do it later". Save the ticked kinds; the Family tab shows a "Still to add" card with one chip per kind not yet recorded.
- Quick add card at the top of Add asset: one sentence ("Gold chain 40 grams 22 carat worth 3 lakh for Lakshmi") is parsed on the device into category, owner, title, value (lakh / crore / k / million), weight, purity (k, kt, carat), metal, type, numbers and dates; a Speak button uses the browser's speech recognition when available. The form opens pre-filled with a note listing what was understood; nothing is saved until the user checks and saves.
- Snap a document / Upload a PDF or photo: read PDF text on the device (pdf-lib / pdf.js) or OCR photos (Tesseract.js from a CDN), guess the category and document type (RC, policy, sale deed, patta, passbook, GIA / IGI report, bill), pre-fill the form, and attach the file to the asset on save with its number and dates.
- Simple mode (Settings toggle): larger text and buttons, only Add asset, Say it, Snap a document and "Ask family for help" (opens an email to the other adults); extra shortcuts hidden.
- Nominee hand-over (`/handover`, admins): nominees (name, relation, email), "Tell nominees if no admin opens the app for" Off / 60 / 90 / 180 days, where the pack and original papers are kept, a note. Record each admin opening; when the limit passes, email the nominees where the papers are (server cron in cloud mode). "Make hand-over pack" builds one self-contained HTML file (optionally with document copies) encrypted with AES-256-GCM from a passphrase (PBKDF2); it opens offline in any browser only with that passphrase.
- Backup reminder (Settings: Off / Month / 3 months): the Family tab shows "Time for a backup" with a one-tap encrypted JSON backup; mark it done only when the file was actually saved or shared.

AI HELP (never use AI models from Chinese companies):
- On the device, by default: Transformers.js with Xenova/all-MiniLM-L6-v2 (Microsoft's MiniLM) compares a sentence or document text with a one-line description of each category (and document type) when the keyword rules found none; take the top one only when it is clearly ahead.
- Optional online AI in a Supabase Edge Function "ai" (ask me for a GitHub token with Models: read, GITHUB_MODELS_TOKEN, model openai/gpt-4.1-mini; or ANTHROPIC_API_KEY for Claude): returns one JSON object for an asset or a statement. Check every value against the family's own categories, members, options and banks before it reaches a form; never auto-apply an AI-read statement balance.
- Show a purple "✨ AI-powered" label on Quick add and the Statement agent, a "✨ AI fills in the forms for you" pill on the home page hero and a "How AI helps" section (Say it, Snap a document, Statement agent, AI you can trust, Built with AI), and a Settings "AI help" toggle that shows which AI is in use.

EXPORTS / IMPORTS (per member, per category or whole family): PDF statement; Excel with a Summary sheet, one sheet per category and a Members sheet; CSV (protect against formula injection); JSON backup including documents (optionally passphrase-encrypted); ZIP of all documents as Member/Category/Asset/file with a Joint folder and INDEX.csv. Import a JSON backup and an Excel template.

SAMPLE DATA:
- "Try the demo family" on the home page opens a read-write demo "Kumar family" (seed it the first time): Ravi (Husband, admin), Lakshmi (Wife, admin), Arjun (Son, adult), Priya (Daughter, adult), Kiran (Son, minor, no email), Meera (Daughter, minor with email), Rohan (Son, minor). Use @example.com emails and never send real emails for the demo.
- At least one asset in every category, e.g. ancestral land 50/50 Ravi and Lakshmi ₹48,00,000 with sale deed and EC; Hyderabad apartment; SBI savings with an FD; Zerodha demat; loan to cousin Suresh with a repayment; gold necklace and bangles in a joint SBI locker; a GIA-certified 0.90 ct F VS1 diamond solitaire ring for Lakshmi ₹4,50,000; Titan watch; Maruti Brezza with RC and insurance; HDFC term plan; LIC Jeevan Anand; Sukanya Samriddhi for Meera; an inherited Tanjore painting (Antiques, ₹2,63,000) with a valuation certificate; a nominee (Venkat Rao, brother) with a 90-day inactivity check; setup marked done; last backup 40 days ago so the backup reminder shows; plus sample PDF documents and photos, and licence / passport records with expiry dates.
- An empty family shows a "Load sample data" card on the Family tab.

FINAL CHECKS (fix anything that fails, then tell me the results):
1. Adding a member creates their tab at once; adding an asset updates the family total at once; a 60/40 joint asset is counted once.
2. In every category, add, view and delete several documents; files are encrypted in storage; a PDF opens in the viewer.
3. Add / edit / delete emails all members; several quick edits arrive as one email within 1 minute.
4. A deleted asset appears in Recently deleted and can be restored.
5. The quarterly report runs and emails a PDF.
6. The PDF, Excel and ZIP exports open correctly and the ZIP has every document.
7. A user from another family cannot see or open anything of this family (test with two accounts).
9. The quarterly job sends no email for a quarter with no additions or deletions.
11. Guided setup, quick add from one sentence, an RC PDF pre-filling the form, simple mode and the sealed hand-over pack all work, and Hindi / Spanish show no English labels.
10. The statement agent updates the demo SBI, HDFC and Zerodha balances automatically, leaves Groww for review, asks for the balance of the locked ICICI PDF, and reads nothing twice.
8. Every signed-in page shows "Go back to main page" and "Log out"; the category tiles are all the same size; it works at 375px phone width and on desktop with no horizontal scrolling.
```
