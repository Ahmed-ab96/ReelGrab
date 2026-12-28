# ReelGrab

A free, self-hosted video & audio downloader. Paste a TikTok, Instagram Reels
or YouTube Shorts link, preview it, and download it as **MP4** (quality
selectable) or extract the audio as **MP3**. No third-party API, no keys, no
database — everything runs inside one Next.js app on Vercel's free Hobby tier.

## Stack

- **Next.js 14** (App Router) + TypeScript + Tailwind CSS, dark mobile-first UI.
- **yt-dlp**: the official standalone Linux binary (PyInstaller build — no
  Python needed), fetched into `bin/` by the npm `postinstall` script
  (`scripts/install-ytdlp.js`).
- **ffmpeg**: from the `ffmpeg-static` npm package, with a gzip-compressed
  fallback vendored at `bin/ffmpeg-gz` (inflated to `/tmp` on first use).

## How it works

- `POST /api/resolve` — runs `yt-dlp -J` and returns title, thumbnail,
  duration and the selectable format list.
- `GET /api/download?url=…&mode=video|audio&format=…` — streams yt-dlp's
  output straight to the response as an attachment. When a combined
  video+audio format exists, the video is piped through untouched (no temp
  files, low CPU). Audio extraction (MP3) and any stream merging run against
  a temp file in `/tmp` — yt-dlp cannot postprocess or merge when writing to
  stdout — and the finished file is streamed with a `Content-Length`. There
  is a basic per-IP cooldown of one download per 10 seconds.

`lib/ytdlp.ts` is the single place yt-dlp is invoked, so if platforms start
blocking Vercel's datacenter IPs, a third-party API can be swapped in behind
the same interface without touching the UI.

Notes:

- Only single-file formats containing both video and audio are offered for
  video downloads, so nothing is re-encoded. If a platform serves no combined
  format (YouTube can), the download falls back to `bv*+ba`, which merges the
  best video + audio streams with the bundled ffmpeg via a temp file.
- If the yt-dlp binary is missing from `bin/` at request time, the resolver
  downloads it to `/tmp` on first use (one-off per function instance).

## Run locally

```bash
npm install   # also fetches yt-dlp into bin/
npm run dev
```

## Deploy to Vercel (free)

1. Push this repository to GitHub.
2. Sign in at [vercel.com](https://vercel.com) with the free Hobby plan.
3. **Add New → Project → Import** the repository. Vercel detects Next.js
   automatically — no settings to change.
4. Deploy. The first build installs dependencies (which fetches yt-dlp) and
   publishes the app.

`vercel.json` sets `maxDuration: 300` for the API routes (Hobby allows up to
300 s), and `next.config.js` includes `bin/` and the ffmpeg-static binary in
both functions' bundles (Vercel's limit is 250 MB — the whole bundle stays
around 100 MB).

## Save from the iOS Share Sheet

`GET /api/download` streams the finished file, so an iOS Shortcut can save a
shared video straight to Photos — no app, no sign-in.

### One-tap install

Open the web app on the iPhone (in Safari) and tap **Add Video Shortcut** (or
**Add Audio Shortcut**). The buttons download a `.shortcut` file from
`GET /api/shortcut/reelgrab-video.shortcut?mode=video|audio`.

The workflow is generated for the host you are browsing, so the same page
works on the preview and on your deployed URL. Because the Shortcuts app only
imports signed shortcut files (since iOS 15), the generated plist is sent to
[Shortcuty's free signing service](https://github.com/Shortcuty/Signing-Server-API-Documentation)
and the signed copy — an AEA1 archive — is what gets served. Signed copies are
cached in the function instance, so the service is called once per host and
mode.

Open the downloaded file (Safari's downloads list, or Files → Downloads) and
tap **Add Shortcut**. ReelGrab then appears in the share sheet.

**Important:** the preview link (`*.--preview.freemilk.app`) is private to the
owner's FreeMilk account, so a shortcut created while browsing the preview
cannot reach the API — its downloads come back empty. Publish the app
(Project Details → Publish, or deploy to Vercel first) and add the shortcut
from that public page instead. The page shows a reminder when you are on the
preview.

The API address is baked in when the shortcut is downloaded, so after
publishing you must delete the old shortcut and add it again from the public
page. To check which one is installed: open the shortcut in Shortcuts and look
at the domain in its **Get Contents of URL** action.

### Saving to Photos from the page

On the page, **Download MP4** saves the file through the browser (Files).
When the browser supports the Web Share API with files (Safari on iOS does),
a **Save to Photos** button appears after the download — it opens the share
sheet, where **Save Video** puts the clip straight into Photos instead.

### Manual recipe (fallback)

1. Shortcuts → **+** → add **Receive [URLs] input from Share Sheet**.
2. Add **URL Encode** and set its input to *Shortcut Input* (so `&` and `?`
   inside shared links can't break the query).
3. Add a **Text** action:

   ```
   https://<host>/api/download?url=[URL-Encoded Text]&mode=video
   ```

   Replace `<host>` with your public URL — the published `slug.freemilk.app`
   link or your Vercel URL. The preview link only opens for the owner's
   FreeMilk account, so the Shortcuts app cannot fetch it.
4. Add **Get Contents of URL** with that text as the URL.
5. Add **Save to Photo Library**.
6. Optional: add **Show Notification** — "Saved to Photos".

### Limits

One download per 10 s per IP (the API answers 429 in between), YouTube links
currently fail with the bot-check message until that is fixed, and very large
videos are capped on the preview host (fine once deployed to Vercel). If a
download fails, the shortcut shows the API's error message. Signing depends on
the third-party Shortcuty service — if it is down, the endpoint answers 502
with its message instead of a file. If iOS still refuses an import, use the
manual recipe above and tell us what Shortcuts says.

Any non-video answer (a 429, a 503 from the hosting edge, or the preview's
"site not found" page) makes **Save to Photo Library** a silent no-op and the
"Saved to Photos." notification still fires — that is Shortcuts' behaviour, not
a sign the download worked.

## Updating yt-dlp

Extractors break as platforms change; new yt-dlp releases usually fix them
within days. To update, replace `bin/yt-dlp` with the latest
`yt-dlp_linux` from the [yt-dlp releases page](https://github.com/yt-dlp/yt-dlp/releases)
and redeploy (or just delete it and let `postinstall` fetch the latest).

## Troubleshooting

- **"Could not fetch that link"** on a valid URL — the platform is likely
  blocking datacenter IPs. Update the yt-dlp binary first; if it persists,
  swap a third-party resolver API in behind `lib/ytdlp.ts`.
- **YouTube returns a bot-check message** — YouTube aggressively flags
  datacenter IPs ("Sign in to confirm you're not a bot") for *all* yt-dlp
  player clients. Without YouTube cookies there is no clean fix on free
  hosting; TikTok and Instagram are unaffected. Getting past it reliably
  needs either YouTube cookies (browser export, see the yt-dlp cookie wiki)
  or a third-party resolver behind `lib/ytdlp.ts`.
- **Audio downloads fail** — check that the ffmpeg binary resolves
  (`ffmpeg-static` or `bin/ffmpeg.gz`).
- **Long videos time out** — keep to Shorts/Reels-length clips; the scope of
  this app is short-form video.

Personal use only — respect the platforms' terms and creators' rights.
