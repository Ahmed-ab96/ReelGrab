# KDown

A free, self-hosted video and audio downloader. Download public videos from
TikTok, Instagram, YouTube or Facebook as **MP4**, or extract audio as **MP3**.
KDown includes an English and Kurdish Sorani interface and needs no account,
third-party API keys or database — everything runs inside one Next.js app on
Vercel's free Hobby tier.

## Stack

- **Next.js 14** (App Router) + TypeScript + Tailwind CSS, dark mobile-first UI.
- **yt-dlp**: the official standalone Linux binary (PyInstaller build — no
  Python needed), refreshed by `scripts/install-ytdlp.js`.
- **YouTube PO tokens**: the pinned BgUtils plugin and Node.js script provider
  are installed by `scripts/install-bgutil.js`. Token generation runs on demand
  for YouTube's `mweb` client, then KDown falls back to legacy clients if
  that fails. Script mode spawns Node once per token, so it is intended for the
  app's modest request volume rather than high-concurrency workloads.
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
4. Deploy. The first build installs dependencies, refreshes yt-dlp, compiles
   the pinned BgUtils provider, and publishes the app.

`vercel.json` sets `maxDuration: 300` for the API routes (Hobby allows up to
300 s). `next.config.js` includes only the yt-dlp, ffmpeg, and BgUtils runtime
files needed by the API functions (Vercel's function bundle limit is 250 MB).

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
tap **Add Shortcut**. KDown then appears in the share sheet.

**Important:** the preview link (`*.--preview.freemilk.app`) is private to the
owner's FreeMilk account, so Shortcuts cannot reach its API. KDown hides the
shortcut download buttons on the preview and rejects direct shortcut requests
there. Publish the app (Project Details → Publish, or deploy to Vercel first),
then install a fresh shortcut from that public page. Delete any shortcut that
was previously installed from the private preview.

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

Downloads have a 10 s per-IP cooldown; Share Sheet requests use a separate
cooldown so a recent browser test does not block a shortcut. PO tokens may not
bypass YouTube's IP-based bot checks, and very large videos are capped on the
preview host (fine once deployed to Vercel). Signing depends on
the third-party Shortcuty service — if it is down, the endpoint answers 502
with its message instead of a file. If iOS still refuses an import, use the
manual recipe above and tell us what Shortcuts says.

An error response (such as 429 or 503) can leave Photos empty. The shortcut's
final notice says "KDown finished. Check Photos." rather than claiming that
a save succeeded. A shortcut installed from a private preview cannot access the
API; install a fresh one from the public app URL.

## Updating yt-dlp

Extractors break as platforms change; new yt-dlp releases usually fix them
within days. To update, replace `bin/yt-dlp` with the latest
`yt-dlp_linux` from the [yt-dlp releases page](https://github.com/yt-dlp/yt-dlp/releases)
and redeploy (or just delete it and let `postinstall` fetch the latest).

## Troubleshooting

- **"Could not fetch that link"** on a valid URL — the platform is likely
  blocking datacenter IPs. Update the yt-dlp binary first; if it persists,
  swap a third-party resolver API in behind `lib/ytdlp.ts`.
- **YouTube returns a bot-check message** — KDown requests a BgUtils PO
  Token for YouTube's `mweb` client, then retries legacy clients. This can help,
  but does not bypass every datacenter IP restriction; YouTube cookies or a
  less-restricted host may still be needed. TikTok and Instagram are unaffected.
- **Audio downloads fail** — check that the ffmpeg binary resolves
  (`ffmpeg-static` or `bin/ffmpeg.gz`).
- **Long videos time out** — keep to Shorts/Reels-length clips; the scope of
  this app is short-form video.

Personal use only — respect the platforms' terms and creators' rights .
