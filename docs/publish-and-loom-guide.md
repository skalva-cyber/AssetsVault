# AssetsVault publish and Loom guide

Nov 28, 2026 · Srinivas Kalva

The app is live at https://assetsvault.vercel.app (published from GitHub, `skalva-cyber/AssetsVault`). Two narrated videos (voice and captions) are in `media/`: `AssetsVault-walkthrough.mp4` (3 min 57 s: what the app is, every feature, laptop / web / phone, then the statement agent) and `AssetsVault-statement-agent-walkthrough.mp4` (4 min 20 s, the agent only).

## Option A: GitHub + Vercel (recommended for the app already built)

This publishes the tested AssetsVault app at a public address such as `assetsvault.vercel.app`, free. Each visitor's data stays in their own browser, and the site can be installed like an app. It takes about 15 minutes.

**1. Put the code on GitHub**

1. Unzip `assetsvault-source.zip` from your D:\\ folder. You get a folder called `AssetsVault`.
2. Create a free account at github.com if you don't have one.
3. Install GitHub Desktop (desktop.github.com) and sign in with that account. It's needed because the project has 125 files and the GitHub website uploads only 100 at a time.
4. In GitHub Desktop: File > Add local repository > choose the `AssetsVault` folder. When it says it is not a repository, click "create a repository" > Create repository.
5. Click "Publish repository". Keep "Keep this code private" ticked if you like (Vercel can still read it) > Publish.

**2. Publish with Vercel**

1. Go to vercel.com > Sign Up > "Continue with GitHub" (the free Hobby plan is enough).
2. Click Add New > Project. Find `AssetsVault` and click Import. If it isn't listed, click "Adjust GitHub App Permissions" and allow that repository.
3. Leave every setting as it is. The included `vercel.json` already tells Vercel how to build. Click Deploy.
4. Wait about 3 to 5 minutes. When you see "Congratulations", click the preview to open the site. The address looks like `https://assetsvault-xxxx.vercel.app`.
5. Optional: Settings > Domains to rename it, for example `assetsvault-kalva.vercel.app`.

**3. Check it before you send the link**

- Open the address on your phone and your computer. Tap "Try the demo family" and check the totals show ₹3,07,37,000.
- On Chrome or Edge, an "Install the app" button appears on the home page (iPhone: Share > Add to Home Screen).
- Any later change: replace the files in the folder, then in GitHub Desktop click Commit and Push. Vercel republishes automatically.

Optional real cloud and email: add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in Vercel > Settings > Environment Variables, then Redeploy. The README covers the Supabase and Resend setup.

Optional real Gmail for the statement agent: create an OAuth web client in Google Cloud (Gmail API enabled, scope `gmail.readonly`, authorised JavaScript origin `https://assetsvault.vercel.app`), then add `EXPO_PUBLIC_GOOGLE_CLIENT_ID` in Vercel and Redeploy. A "Connect Gmail (read-only)" button then appears on the Statement agent page. The README section "Statement agent" has the full steps.

## Option B: Lovable Publish (only if you rebuild it in Lovable)

Use this only for a version you build in Lovable with the four Lovable prompts. The app already built and tested here can't be imported into Lovable, because it uses a different framework.

1. After the four prompts finish, check the preview in Lovable, including demo sign-in and the final checks from prompt 4.
2. Click **Publish** (top right) > Publish. Lovable gives you an address like `assetsvault.lovable.app`.
3. If you change anything later, click Publish > Update so the live site picks it up.
4. Optional: connect GitHub from Lovable (GitHub > Connect) to keep a copy of the code, and deploy that repository on Vercel exactly as in Option A.

## Loom demo (under 5 minutes)

The ready-made video is `media/AssetsVault-walkthrough.mp4`: 4 min 50 s with a voice-over and on-screen captions. It explains the app first (for any family, anywhere), shows where it runs (web, phone, and the Windows installer creating its own desktop app), then every feature, including Antiques, transfers by the head of household, 10 languages and the family's own currency, then the statement agent, and ends with a concluding statement. The voice is computer-generated (an English text-to-speech voice), so you may prefer to record your own using the script below. `media/AssetsVault-statement-agent-walkthrough.mp4` is a longer look at the agent alone.

- **Quickest:** in Loom (loom.com), click New video > Upload a video and choose the mp4. Title it "AssetsVault demo", then Share > Copy link.
- **Your own voice:** install the Loom desktop app or Chrome extension, pick "Screen and camera", open https://assetsvault.vercel.app in a full-size window, and follow the script. For the phone part, open the same address on your phone, or use the browser's device toolbar (F12 > phone icon).

Before recording: log out, close other tabs, set the browser zoom to 100%, and turn on Do Not Disturb.

| Time | On screen | What to say |
| --- | --- | --- |
| 0:00–0:21 | Home page | "This is AssetsVault: a private vault where any family, anywhere in the world, records everything it owns, and every paper that proves it. It works on the web at assetsvault.vercel.app, on your mobile phone, and on your laptop as its own app. It is for tracking only. No trading, no payments, and no money ever moves." |
| 0:21–0:47 | Windows setup steps, then the installed desktop app; "Try the demo family" | "To install it on any Windows laptop, run the AssetsVault setup file. Click next, choose a folder, and finish. No administrator rights are needed. A desktop shortcut appears, and AssetsVault opens in its own window, like any other app. Signing in is simple: a six digit code sent to your email, or continue with Gmail. Let's open the demo family." |
| 0:47–1:12 | Family tab, Ravi's tab, Kiran (a minor) | "The family tab shows the consolidated net worth. Joint assets are counted once, by each person's share, with totals by member and by category. Every member has their own tab, with their email, driving licence, passport, and their own assets. Children can be added too. Minors are managed by their parents, and the head of the household decides who can see whose assets." |
| 1:12–1:45 | Add asset > Antiques; diamond ring documents; loan to Suresh | "There are eighteen kinds of assets: land, homes, bank and demat accounts, loans, jewellery, diamonds, lockers, vehicles, insurance, and now antiques. You can create your own categories too. Each asset keeps its documents, like deeds, certificates and photos, encrypted. Missing papers are flagged. Loans you have given to people or companies keep their name, address, phone and notes, so nothing depends on memory." |
| 1:45–2:08 | Diamond ring > Transfer to Priya; Arjun's page > Transfer all to Priya | "The head of the household can transfer any asset to another member in one tap. The details, documents and history move with it, so nothing is typed again. Or move everything one member owns at once, for example after a marriage, a move abroad, or a succession." |
| 2:08–2:46 | Mailbox, Checklists, Reminders, Reports, Export | "Any add, edit, delete or transfer is emailed to every family member straight away, showing exactly what changed. The documents checklist and nominee readiness show what is missing, so your family knows what exists, and where the proof is. Reminders cover premiums, loan dues, and licence and passport expiry. Each quarter, everyone gets a summary, but only if something was added or deleted. Export everything as a PDF statement, Excel, CSV, an encrypted backup, or a ZIP of every document." |
| 2:46–3:02 | Search, Activity, Settings (second admin) | "Search finds anything in seconds. Recently deleted lets you undo a mistake, and the activity log records every change, who made it, and when. For extra safety, deleting a valuable asset can require a second admin to approve it." |
| 3:02–3:33 | Settings > language (हिन्दी, Español); family currency $ USD | "It speaks your language. Choose from ten, including Hindi, Telugu, Tamil, Kannada, Spanish, French, German, Portuguese and Chinese. And it uses your family's own currency. Switch to US dollars, euros, pounds, dirhams and more, and every total converts at your own rates. Privacy comes first. Documents and details are encrypted, and one family can never see another family's data." |
| 3:33–3:44 | The same site on a phone | "Here is the same vault on a mobile phone. Add it to your home screen on Android or iPhone, and it opens like an app, even without internet." |
| 3:44–4:24 | Statement agent > Check emails now > Needs you > Groww, ICICI, Kotak > Check again > main page | "Now the statement agent. With read-only access to Gmail, it reads the statements your banks and brokers send, and updates closing balances for you. Eight emails read. Three balances were updated straight away, and three need a quick look. When it is not sure, it asks. One tap approves Groww. We type the ICICI balance from its locked statement, and ignore Kotak, which isn't ours. It never goes backwards. Older statements are skipped, and nothing is read twice. Back on the main page, the net worth has gone up, every member was emailed, and nobody typed a single balance." |
| 4:24–4:50 | Main page total (concluding statement) | "Every family's wealth is scattered across papers, inboxes and memory. AssetsVault brings it all into one private place, in your language and your currency. It keeps every member informed, and keeps balances up to date on its own. So when it matters most, your family knows exactly what it owns, and where the proof is. AssetsVault: on your laptop, on the web, and on your phone. Thank you for watching." |

After recording: in Loom, trim the start and end, then Share > Copy link. Check the link opens in a private browser window before sending it.
