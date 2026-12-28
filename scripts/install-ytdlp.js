// npm postinstall: fetch the official yt-dlp standalone Linux binary into bin/
// when it is not already vendored there. The binary is ~41 MB, which is too big
// for some mirrors of this repository, so it is restored at install time the
// same way ffmpeg-static fetches its binary. Failing here is not fatal — the
// resolver in lib/ytdlp.ts also downloads it to /tmp on first use.
const fs = require('fs');
const path = require('path');

const URL =
  'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
const target = path.join(__dirname, '..', 'bin', 'yt-dlp');

async function main() {
  if (
    fs.existsSync(target) &&
    fs.statSync(target).isFile() &&
    fs.statSync(target).size > 1_000_000
  ) {
    console.log('[reelgrab] bin/yt-dlp already present, skipping download.');
    return;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  console.log('[reelgrab] downloading yt-dlp standalone binary…');
  const res = await fetch(URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(target, buffer);
  fs.chmodSync(target, 0o755);
  console.log(`[reelgrab] saved bin/yt-dlp (${(buffer.length / 1048576).toFixed(1)} MB).`);
}

main().catch((err) => {
  console.warn(`[reelgrab] yt-dlp download skipped: ${err.message}`);
  process.exit(0);
});
