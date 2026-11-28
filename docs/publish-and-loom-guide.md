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

The ready-made video is `media/AssetsVault-walkthrough.mp4`: 3 min 57 s with a voice-over and on-screen captions. It explains the app first, then every feature, shows it on a laptop and on a phone, and ends with the statement agent. The voice is computer-generated (an English text-to-speech voice), so you may prefer to record your own using the script below. `media/AssetsVault-statement-agent-walkthrough.mp4` is a longer look at the agent alone.

- **Quickest:** in Loom (loom.com), click New video > Upload a video and choose the mp4. Title it "AssetsVault demo", then Share > Copy link.
- **Your own voice:** install the Loom desktop app or Chrome extension, pick "Screen and camera", open https://assetsvault.vercel.app in a full-size window, and follow the script. For the phone part, open the same address on your phone, or use the browser's device toolbar (F12 > phone icon).

Before recording: log out, close other tabs, set the browser zoom to 100%, and turn on Do Not Disturb.

| Time | On screen | What to say |
| --- | --- | --- |
| 0:00–0:50 | Home page, scroll to the categories | "This is AssetsVault: a private vault where an Indian family records every asset it owns, and every paper that proves it. It runs everywhere: on your laptop in any browser, on the web at assetsvault.vercel.app, and on your mobile phone, where it installs like an app and works offline. It is for tracking only: no trading, no payments, no money moves. There are 17 kinds of assets, plus categories you create." |
| 0:50–1:15 | "Try the demo family". Family tab, scroll | "Signing in is a 6-digit code sent to your email, or continue with Gmail. The family tab shows the consolidated net worth, with joint assets counted once by share, then totals by member and category, and reminders coming up." |
| 1:15–1:40 | Ravi's tab, then Lakshmi > diamond ring | "Every member has a tab with their email, driving licence, passport and assets. Each asset keeps its documents, encrypted on the device, and missing papers are flagged." |
| 1:40–2:05 | Mailbox, Documents checklist, Reminders | "Add, edit or delete anything and every family member is emailed at once. The checklist shows what's missing; reminders cover premiums, loan dues, and licence and passport expiry." |
| 2:05–2:25 | Quarterly reports, Export | "Every quarter all members get a summary, but only if something was added or deleted. Everything exports as PDF, Excel, CSV, a backup or a ZIP of every document." |
| 2:25–2:45 | The same site on a phone | "Here's the same vault on a phone. On Android or iPhone, add it to the home screen and it opens like an app, even offline." |
| 2:45–3:40 | Statement agent > Check emails now > Needs you > Update Groww, type ICICI balance, Ignore Kotak > History > Check again | "The newest feature is the statement agent. It reads the statements your banks and brokers email you, with read-only Gmail access, and updates closing balances. Eight emails read: three updated straight away, three need a look. When it isn't sure, it asks. It never goes backwards: older statements are skipped, and nothing is read twice." |
| 3:40–3:57 | Main page total | "The family net worth has gone up and every member was emailed, without typing a single balance. AssetsVault: on your laptop, on the web, and on your phone." |

After recording: in Loom, trim the start and end, then Share > Copy link. Check the link opens in a private browser window before sending it.
