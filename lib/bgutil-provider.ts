import fs from 'fs';
import path from 'path';

const PROVIDER_VERSION = '2.0.2';
const PROVIDER_RELATIVE_PATH = path.join(
  'bin',
  'bgutil-ytdlp-pot-provider',
  'server'
);
const PLUGIN_RELATIVE_PATH = path.join('bin', 'yt-dlp-plugins');
const ROOTS = [process.cwd(), process.env.LAMBDA_TASK_ROOT ?? ''].filter(Boolean);

export type YouTubeOptions = {
  args: string[];
  fallbackArgs: string[];
  usesProvider: boolean;
};

type ProviderFiles = {
  serverDir: string;
  pluginDir: string;
};

let youtubeSlotTaken = false;
const youtubeWaiters: Array<() => void> = [];

function findProviderFiles(): ProviderFiles | null {
  for (const root of ROOTS) {
    const serverDir = path.join(root, PROVIDER_RELATIVE_PATH);
    const pluginDir = path.join(root, PLUGIN_RELATIVE_PATH);
    const pluginZip = path.join(
      pluginDir,
      `bgutil-ytdlp-pot-provider-${PROVIDER_VERSION}.zip`
    );
    if (
      fs.existsSync(path.join(serverDir, 'build', 'generate_once.js')) &&
      fs.existsSync(path.join(serverDir, 'node_modules', 'bgutils-js')) &&
      fs.existsSync(pluginZip)
    ) {
      return { serverDir, pluginDir };
    }
  }
  return null;
}

export function isYouTubeUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return (
      hostname === 'youtu.be' ||
      hostname.endsWith('.youtu.be') ||
      hostname === 'youtube.com' ||
      hostname.endsWith('.youtube.com') ||
      hostname === 'youtube-nocookie.com' ||
      hostname.endsWith('.youtube-nocookie.com')
    );
  } catch {
    return false;
  }
}

export async function acquireYouTubeSlot(url: string): Promise<() => void> {
  if (!isYouTubeUrl(url)) return () => {};

  if (youtubeSlotTaken) {
    await new Promise<void>((resolve) => youtubeWaiters.push(resolve));
  } else {
    youtubeSlotTaken = true;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = youtubeWaiters.shift();
    if (next) next();
    else youtubeSlotTaken = false;
  };
}

export async function withYouTubeSlot<T>(
  url: string,
  operation: () => Promise<T>
): Promise<T> {
  const release = await acquireYouTubeSlot(url);
  try {
    return await operation();
  } finally {
    release();
  }
}

export function youtubeOptionsFor(url: string): YouTubeOptions {
  if (!isYouTubeUrl(url)) {
    return { args: [], fallbackArgs: [], usesProvider: false };
  }

  // The `tv` client can report ordinary videos as DRM protected, so leave it out.
  const legacyArgs = [
    '--extractor-args',
    'youtube:player_client=default,-tv,web_embedded',
  ];
  const files = findProviderFiles();
  if (!files) {
    return { args: legacyArgs, fallbackArgs: [], usesProvider: false };
  }

  return {
    args: [
      '--plugin-dirs',
      files.pluginDir,
      '--extractor-args',
      `youtubepot-bgutilscript:server_home=${files.serverDir}`,
      '--extractor-args',
      'youtube:player_client=mweb',
    ],
    fallbackArgs: legacyArgs,
    usesProvider: true,
  };
}
