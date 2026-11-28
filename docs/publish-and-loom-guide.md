# AssetsVault publish and Loom guide

Nov 28, 2026 · Srinivas Kalva

The app is live at https://assetsvault.vercel.app (published from GitHub, `skalva-cyber/AssetsVault`). Two walkthrough videos are in `media/`: `AssetsVault-statement-agent-walkthrough.mp4` (4 min 20 s, voice narration and captions, focused on the statement agent) and the earlier general tour `AssetsVault-walkthrough.mp4` (2 min 14 s, captions only).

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

## Loom: statement agent demo (under 5 minutes)

The ready-made video is `media/AssetsVault-statement-agent-walkthrough.mp4`: 4 min 20 s, with a voice-over and on-screen captions. The voice is computer-generated (an English text-to-speech voice), so you may prefer to record your own using the script below.

- **Quickest:** in Loom (loom.com), click New video > Upload a video and choose that mp4. Title it "AssetsVault: statement agent demo", then Share > Copy link.
- **Your own voice:** install the Loom desktop app or Chrome extension, pick "Screen and camera", open https://assetsvault.vercel.app in a full-size window, and follow the script. Do one practice run first. Each run of "Try the demo family" starts fresh, so you can repeat it.

Before recording: log out, close other tabs, set the browser zoom to 100%, and turn on Do Not Disturb.

| Time | On screen | What to say |
| --- | --- | --- |
| 0:00–0:15 | Home page | "This is AssetsVault. This short video is about the statement agent: it reads the statement emails your banks and stock brokers send, and updates closing balances in the vault." |
| 0:15–0:35 | "Try the demo family". Family tab, then Ravi's tab, scroll to SBI Savings | "Here is the Kumar demo family, net worth about three crore seven lakh. Ravi's SBI savings shows four lakh twenty-five thousand. Someone typed that by hand and it's out of date." |
| 0:35–1:10 | Main page > Statement agent | "The agent looks only for statements from banks, brokers and CDSL or NSDL. It is read-only: it never sends, changes or deletes email, and never moves money. On the live site you connect Gmail read-only; the demo uses a sample inbox of eight emails. Automatic updates only happen when the bank and the account number both match." |
| 1:10–1:25 | Check emails now | "Eight emails read. Three balances updated straight away, and three need a quick look." |
| 1:25–2:00 | Needs you: Kotak, ICICI, Groww | "Kotak: there's no Kotak account in the vault, so it asks which account this is. ICICI: the PDF is password-protected, so it asks me to type the balance. Groww: there's no client ID in the email, so it waits for my OK." |
| 2:00–2:40 | Update Groww demat. Type 51234.50 for ICICI, Update. Ignore Kotak | "One tap updates Groww. For ICICI I open the statement and type the closing balance. Kotak isn't ours, so I ignore it." |
| 2:40–3:10 | History, scroll down | "History shows SBI, HDFC and Zerodha were updated automatically, with old and new values. An older September SBI statement was skipped: it never overwrites a newer balance. Promotions are ignored, and only the figures are kept." |
| 3:10–3:35 | Check emails now again; paste an HDFC statement, Read pasted text | "Checking again finds nothing new: each email is read once. A statement from another inbox can be pasted or uploaded as a PDF." |
| 3:35–4:00 | Main page total, Ravi's SBI Savings | "The family net worth has gone up and nobody typed a balance. Ravi's SBI account now shows four lakh thirty-eight thousand, from the 31 October statement." |
| 4:00–4:20 | Mailbox, then Quarterly reports | "Every change is emailed to all family members, with account numbers masked. And the quarterly summary goes out on 1 January, April, July and October, but only when something was added or deleted that quarter. No changes, no email." |
| 4:20–4:30 | Family tab | "That's the statement agent: Gmail in, closing balances out, and the whole family kept informed." |

After recording: in Loom, trim the start and end, then Share > Copy link. Check the link opens in a private browser window before sending it.
