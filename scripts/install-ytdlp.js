// npm postinstall: keep the official yt-dlp standalone Linux binary current.
// Vercel builds include bin/yt-dlp from the repo, so compare its version with
// GitHub's latest stable release instead of treating any existing file as fresh.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const LATEST_RELEASE_API =
  'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const RELEASE_DOWNLOAD = 'https://github.com/yt-dlp/yt-dlp/releases/download';
const target = path.join(__dirname, '..', 'bin', 'yt-dlp');

function getInstalledVersion(file) {
  try {
    return execFileSync(file, ['--version'], {
      encoding: 'utf8',
      timeout: 10_000,
    }).trim();
  } catch {
    return null;
  }
}

async function main() {
  if (process.env.REELGRAB_SKIP_YTDLP_INSTALL === '1') return;

  const releaseResponse = await fetch(LATEST_RELEASE_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ReelGrab-ytdlp-updater',
    },
  });
  if (!releaseResponse.ok) {
    throw new Error(`GitHub release lookup failed (HTTP ${releaseResponse.status})`);
  }
  const release = await releaseResponse.json();
  const version = release.tag_name;
  if (typeof version !== 'string' || !/^\d{4}\.\d{2}\.\d{2}$/.test(version)) {
    throw new Error('GitHub returned an unexpected yt-dlp release version.');
  }

  if (
    fs.existsSync(target) &&
    fs.statSync(target).isFile() &&
    fs.statSync(target).size > 1_000_000
  ) {
    const installedVersion = getInstalledVersion(target);
    if (installedVersion === version) {
      console.log(`[reelgrab] yt-dlp ${version} is already current.`);
      return;
    }
    console.log(
      `[reelgrab] updating yt-dlp ${installedVersion ?? '(unknown version)'} to ${version}…`
    );
  } else {
    console.log(`[reelgrab] downloading yt-dlp ${version}…`);
  }

  const downloadUrl = `${RELEASE_DOWNLOAD}/${version}/yt-dlp_linux`;
  const response = await fetch(downloadUrl, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Binary download failed (HTTP ${response.status})`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1_000_000) throw new Error('Downloaded yt-dlp binary was unexpectedly small.');

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.download`;
  fs.writeFileSync(temporary, buffer);
  fs.chmodSync(temporary, 0o755);
  fs.renameSync(temporary, target);
  console.log(`[reelgrab] installed yt-dlp ${version} (${(buffer.length / 1048576).toFixed(1)} MB).`);
}

main().catch((err) => {
  // Keep deploys working with the existing binary if GitHub is temporarily down.
  console.warn(`[reelgrab] yt-dlp update skipped: ${err.message}`);
  process.exit(0);
});
