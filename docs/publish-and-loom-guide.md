# AssetsVault publish and Loom guide

Nov 28, 2026 · Srinivas Kalva

The app is ready to publish: the deploy settings are in the code zip and a clean install and build passed. A 2-minute captioned walkthrough video is saved in your D:\\ folder.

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

Optional real cloud and email: add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in Vercel > Settings > Environment Variables, then Redeploy. The README in the zip covers the Supabase and Resend setup.

## Option B: Lovable Publish (only if you rebuild it in Lovable)

Use this only for a version you build in Lovable with the four Lovable prompts. The app already built and tested here can't be imported into Lovable, because it uses a different framework.

1. After the four prompts finish, check the preview in Lovable, including demo sign-in and the final checks from prompt 4.
2. Click **Publish** (top right) > Publish. Lovable gives you an address like `assetsvault.lovable.app`.
3. If you change anything later, click Publish > Update so the live site picks it up.
4. Optional: connect GitHub from Lovable (GitHub > Connect) to keep a copy of the code, and deploy that repository on Vercel exactly as in Option A.

## Loom: 5-minute demo

Two ways to use it:

- **Quickest:** in Loom (loom.com), click New video > Upload a video and choose `AssetsVault-walkthrough.mp4` from your D:\\ folder. It's 2 min 14 s, silent, with captions on screen. You can add a voice-over by recording yourself reading the script below while it plays.
- **Best:** record live. Install the Loom desktop app or Chrome extension, pick "Screen and camera", open your published site (or the preview link) in a full-size browser window, and follow the script. Do one practice run first, so your demo family data is in place.

Before recording: log out, close other tabs, set the browser zoom to 100%, and turn on Do Not Disturb.

| Time | On screen | What to say |
| --- | --- | --- |
| 0:00–0:30 | Home page, then scroll slowly | "Hi, I'm Srinivas. This is AssetsVault, a private vault where an Indian family records every asset it owns, with every paper that proves it. Lands, homes, bank accounts, jewellery, diamonds, lockers, vehicles and insurance. It is tracking only: no trading, no payments, no money ever moves." |
| 0:30–0:50 | Scroll to the category cards and feature tiles | "There are 17 kinds of assets. Each one knows which documents matter, like a sale deed and encumbrance certificate for land, or a GIA certificate for a diamond, so the app flags what is missing." |
| 0:50–1:30 | Tap "Try the demo family". Family tab | "Here is the demo Kumar family. The Family tab shows the consolidated net worth, three crore seven lakh. Joint assets are counted once, split by each person's share, and insurance cover is shown but not counted. Below are totals by member and by category, and reminders coming up." |
| 1:30–2:10 | Tap Ravi, then Lakshmi | "Every family member has their own tab. Ravi's tab shows his driving licence and passport with expiry dates and copies, and his assets. Lakshmi's tab has her jewellery and a diamond ring." |
| 2:10–2:50 | Open the diamond ring, scroll to Documents | "Each asset holds any number of documents: PDFs, photos or camera scans. Files are encrypted on the device before they are stored. Here the GIA certificate and a photo are saved, and the bill is flagged as missing." |
| 2:50–3:00 | Point at the top bar | "Every page has a clear 'Go back to main page' button and a 'Log out' button." |
| 3:00–3:40 | Add asset > Diamonds > fill title and value > Save. Open the mailbox | "Adding an asset takes a few taps. As soon as I save, every family member gets an email showing exactly what changed. In this demo the emails land in this in-app mailbox." |
| 3:40–4:20 | Documents checklist, Reminders, Quarterly reports (Run now), Export | "The documents checklist shows what is missing across the family. Reminders cover premiums, loan dues and licence and passport expiry. Every quarter, all members get a summary email with a PDF of what was added or removed. And everything can be exported as PDF, Excel, CSV, an encrypted backup, or a ZIP of every document." |
| 4:20–4:45 | Log out, Sign in with email code | "Signing in is simple: enter your email and type the 6-digit code we send. No passwords. New users can also continue with Gmail. Each family only ever sees its own data." |
| 4:45–5:00 | Family tab | "That's AssetsVault: every asset tracked, every paper safe, and the whole family kept informed. Thank you." |

After recording: in Loom, trim the start and end, set the title "AssetsVault: family asset vault demo", then Share > Copy link. Check the link opens in a private browser window before sending it.
