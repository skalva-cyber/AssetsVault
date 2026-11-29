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

- Open the address on your phone and your computer. Tap "Try the demo family" and check the totals show ₹3,10,00,000.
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

**Published (earlier version):** https://www.loom.com/share/00aff14702e140c2a8c7fd379577a426. The new 4 min 56 s video with the AI segment is `media/AssetsVault-walkthrough.mp4`; upload it the same way and replace this link.

The ready-made video is `media/AssetsVault-walkthrough.mp4`: 4 min 22 s with a voice-over and on-screen captions. It explains the app first (for any family, anywhere), shows where it runs (web, phone, and the Windows installer creating its own desktop app), then every feature, including Antiques, transfers by the head of household, every screen in 10 languages and the family's own currency, then the easier-to-use features on a phone (3-step setup, one sentence fills the form, snap a document, simple mode, nominee hand-over, backup reminder), then the statement agent, and ends with a concluding statement. The voice is computer-generated (an English text-to-speech voice), so you may prefer to record your own using the script below. `media/AssetsVault-statement-agent-walkthrough.mp4` is a longer look at the agent alone.

- **Quickest:** in Loom (loom.com), click New video > Upload a video and choose the mp4. Title it "AssetsVault demo", then Share > Copy link.
- **Your own voice:** install the Loom desktop app or Chrome extension, pick "Screen and camera", open https://assetsvault.vercel.app in a full-size window, and follow the script. For the phone part, open the same address on your phone, or use the browser's device toolbar (F12 > phone icon).

Before recording: log out, close other tabs, set the browser zoom to 100%, and turn on Do Not Disturb.

| Time | On screen | What to say |
| --- | --- | --- |
| 0:00–0:19 | Home page | "This is AssetsVault: a private vault where any family, anywhere in the world, records everything it owns, and every paper that proves it. It runs on the web, on your phone, and on your laptop as its own app. Tracking only: no trading, no payments, no money ever moves." |
| 0:19–0:38 | Windows setup, the installed desktop app, "Try the demo family" | "On Windows, run the setup file, click next, and finish. No administrator rights needed. A desktop shortcut appears, and AssetsVault opens in its own window. Sign in with a six digit code sent to your email, or with Gmail. Let's open the demo family." |
| 0:38–0:56 | Family tab, Ravi's tab, Kiran (a minor) | "The family tab shows the consolidated net worth. Joint assets are counted once, by each person's share. Every member has a tab with their email, licence, passport and assets. Minors are managed by their parents." |
| 0:56–1:15 | Add asset > Antiques; diamond ring documents | "Eighteen kinds of assets, from land, bank accounts and loans to jewellery, diamonds, insurance and antiques, plus your own categories. Each asset keeps its deeds, certificates and photos, encrypted, and missing papers are flagged." |
| 1:15–1:32 | Diamond ring > Transfer to Priya; Arjun > Transfer all to Priya | "The head of the household can move any asset to another member in one tap, with its documents and history. Or move everything one member owns at once, after a marriage, a move abroad, or a succession." |
| 1:32–2:01 | Mailbox, Checklists, Reminders, Export, Search | "Every add, edit, delete or transfer is emailed to the whole family straight away. Checklists show what is missing. Reminders cover premiums, loan dues and expiry dates, and a quarterly summary goes out only if something changed. Export to PDF, Excel, an encrypted backup, or a ZIP of every document. Search finds anything, and deleted items can be restored." |
| 2:01–2:20 | Settings > हिन्दी (Family tab and Land form in Hindi), Español; family currency $ USD | "Every screen now speaks your language. Choose from ten, including Hindi, Telugu, Tamil, Kannada, Spanish, French and Chinese. And it uses your family's own currency, converting every total at your rates." |
| 2:20–2:41 | Phone: Guided setup (add Anita, tick asset kinds), then one typed sentence fills the Jewellery form | "Here it is on a phone, installed like an app. And it is now much easier to use. A three step setup asks who is in your family, and what you own. Then just say it, or type it, in one sentence. A gold chain, forty grams, twenty two carat, worth three lakh, for Lakshmi. The form fills itself." |
| 2:41–3:00 | Phone: Upload an RC PDF (form pre-filled, file attached); Settings > Simple mode | "Or snap a photo, or upload a PDF of the document. AssetsVault reads the RC, the policy or the deed, fills in the form, and attaches it. Simple mode gives bigger text and buttons, and one tap to ask the family for help." |
| 3:00–3:21 | Phone: Nominee hand-over (nominee, 90 days, passphrase); Settings > backup every month | "Nominee hand-over: if no admin opens the app for ninety days, your nominees are told where the papers are. The sealed pack opens only with your passphrase. And a monthly reminder keeps an encrypted backup on Google Drive, OneDrive or a pen drive." |
| 3:21–3:58 | Statement agent > Check emails now > Needs you > Groww, ICICI, Kotak > Check again > main page | "Now the statement agent. With read-only Gmail access, it reads the statements your banks and brokers send, and updates balances for you. Eight emails read. Three balances were updated straight away, and three need a quick look. One tap approves Groww. We type the ICICI balance from its locked statement, and ignore Kotak, which isn't ours. Older statements are skipped, and nothing is read twice. The net worth has gone up, every member was emailed, and nobody typed a single balance." |
| 3:58–4:22 | Main page total (concluding statement) | "Every family's wealth is scattered across papers, inboxes and memory. AssetsVault brings it into one private place, in your language and currency, and keeps everyone informed. So when it matters most, your family knows exactly what it owns, and where the proof is. AssetsVault: on your laptop, on the web, and on your phone. Thank you for watching." |

After recording: in Loom, trim the start and end, then Share > Copy link. Check the link opens in a private browser window before sending it.
