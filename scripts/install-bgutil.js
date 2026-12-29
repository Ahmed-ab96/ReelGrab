// Install the pinned BgUtils PO Token plugin and its local HTTP provider.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const VERSION = '2.0.2';
const PLUGIN_SHA256 =
  'a26b980bf6d8e8400d8f21445daa4d8381bf6183d20f0be309391f86b31e27ef';
const ROOT = path.join(__dirname, '..');
const PLUGIN_DIR = path.join(ROOT, 'bin', 'yt-dlp-plugins');
const PLUGIN_ZIP = path.join(
  PLUGIN_DIR,
  `bgutil-ytdlp-pot-provider-${VERSION}.zip`
);
const PROVIDER_DIR = path.join(ROOT, 'bin', 'bgutil-ytdlp-pot-provider');

function run(command, args, cwd) {
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: {
      ...process.env,
      npm_config_audit: 'false',
      npm_config_fund: 'false',
    },
  });
}

async function download(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'ReelGrab-bgutil-installer' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    throw new Error(`Download failed (HTTP ${response.status}): ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function isValidPlugin(file) {
  if (!fs.existsSync(file)) return false;
  const digest = crypto
    .createHash('sha256')
    .update(fs.readFileSync(file))
    .digest('hex');
  return digest === PLUGIN_SHA256;
}

function isProviderInstalled() {
  try {
    const packageJson = JSON.parse(
      fs.readFileSync(path.join(PROVIDER_DIR, 'server', 'package.json'), 'utf8')
    );
    return (
      packageJson.version === VERSION &&
      fs.existsSync(path.join(PROVIDER_DIR, 'server', 'build', 'main.js')) &&
      fs.existsSync(
        path.join(PROVIDER_DIR, 'server', 'node_modules', 'express', 'package.json')
      )
    );
  } catch {
    return false;
  }
}

async function main() {
  fs.mkdirSync(PLUGIN_DIR, { recursive: true });
  if (!isValidPlugin(PLUGIN_ZIP)) {
    const plugin = await download(
      `https://github.com/Brainicism/bgutil-ytdlp-pot-provider/releases/download/${VERSION}/bgutil-ytdlp-pot-provider.zip`
    );
    const digest = crypto.createHash('sha256').update(plugin).digest('hex');
    if (digest !== PLUGIN_SHA256) {
      throw new Error('BgUtils plugin archive failed its SHA-256 check.');
    }
    const temporaryPlugin = `${PLUGIN_ZIP}.download`;
    fs.writeFileSync(temporaryPlugin, plugin);
    fs.renameSync(temporaryPlugin, PLUGIN_ZIP);
  }

  if (isProviderInstalled()) {
    console.log(`[reelgrab] BgUtils PO Token provider ${VERSION} is ready.`);
    return;
  }

  const temporaryRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'reelgrab-bgutil-')
  );
  const sourceArchive = path.join(temporaryRoot, 'provider.tar.gz');
  try {
    const archive = await download(
      `https://github.com/Brainicism/bgutil-ytdlp-pot-provider/archive/refs/tags/${VERSION}.tar.gz`
    );
    fs.writeFileSync(sourceArchive, archive);
    fs.rmSync(PROVIDER_DIR, { recursive: true, force: true });
    fs.mkdirSync(PROVIDER_DIR, { recursive: true });
    run(
      'tar',
      ['-xzf', sourceArchive, '-C', PROVIDER_DIR, '--strip-components=1'],
      ROOT
    );

    const serverDir = path.join(PROVIDER_DIR, 'server');
    run('npm', ['ci', '--no-audit', '--no-fund'], serverDir);
    run('npm', ['exec', '--', 'tsc'], serverDir);
    run('npm', ['prune', '--omit=dev', '--no-audit', '--no-fund'], serverDir);

    if (!isProviderInstalled()) {
      throw new Error('BgUtils provider installation did not produce its runtime files.');
    }
    console.log(`[reelgrab] installed BgUtils PO Token provider ${VERSION}.`);
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[reelgrab] BgUtils provider installation failed: ${err.message}`);
  process.exit(1);
});
