import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import {
  isYouTubeUrl,
  acquireYouTubeSlot,
  withYouTubeSlot,
  youtubeOptionsFor,
} from './bgutil-provider';

// ffmpeg-static ships a plain JavaScript entry point without usable TypeScript
// typings, so resolve it through require instead of a typed import.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpegStatic = require('ffmpeg-static') as string | null;

export type FormatOption = {
  id: string;
  label: string;
  height: number | null;
  filesize: number | null;
};

export type PreviewInfo = {
  id: string;
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  formats: FormatOption[];
};

type YtDlpFormat = {
  format_id?: string;
  vcodec?: string;
  acodec?: string;
  ext?: string;
  height?: number | null;
  fps?: number | null;
  filesize?: number | null;
  filesize_approx?: number | null;
};

type YtDlpInfo = {
  id?: string;
  title?: string;
  thumbnail?: string;
  duration?: number;
  uploader?: string;
  formats?: YtDlpFormat[];
};

const CANDIDATE_ROOTS = [
  process.cwd(),
  path.join(process.cwd(), '..'),
  process.env.LAMBDA_TASK_ROOT ?? '',
].filter(Boolean);

function candidatePaths(...segments: string[]): string[] {
  return CANDIDATE_ROOTS.map((root) => path.join(root, ...segments));
}

// Resolved (and made executable) binary paths, cached per function instance.
const preparedPaths = new Map<string, string>();

/**
 * child_process can only spawn files with the exec bit set, and that bit is not
 * guaranteed to survive the packaging of the function bundle. Copying the file
 * to /tmp and chmod'ing it there always works on Vercel.
 */
function ensureExecutable(file: string): string {
  const cached = preparedPaths.get(file);
  if (cached) return cached;

  fs.accessSync(file, fs.constants.R_OK); // throws a useful error when missing
  const isCompressedFfmpeg = path.basename(file).includes('ffmpeg-gz');
  if (isCompressedFfmpeg) {
    // The gzip fallback may retain its executable bit in deployment bundles,
    // but it must always be inflated before it can be launched as ffmpeg.
    const dir = path.join(os.tmpdir(), 'reelgrab-bin');
    const target = path.join(dir, 'ffmpeg');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(target, zlib.gunzipSync(fs.readFileSync(file)));
    fs.chmodSync(target, 0o755);
    preparedPaths.set(file, target);
    return target;
  }

  try {
    fs.accessSync(file, fs.constants.X_OK);
    preparedPaths.set(file, file);
    return file;
  } catch {
    // The exec bit is missing: fall through to a /tmp copy.
  }

  const dir = path.join(os.tmpdir(), 'reelgrab-bin');
  const target = path.join(dir, path.basename(file).replace(/\.gz.*$/, ''));
  if (!fs.existsSync(target)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(file, target);
    fs.chmodSync(target, 0o755);
  }
  preparedPaths.set(file, target);
  return target;
}

const YTDLP_URL =
  'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';

async function downloadYtDlpToTmp(): Promise<string> {
  const dir = path.join(os.tmpdir(), 'reelgrab-bin');
  const target = path.join(dir, 'yt-dlp');
  if (fs.existsSync(target) && fs.statSync(target).size > 1_000_000) {
    return ensureExecutable(target);
  }
  const res = await fetch(YTDLP_URL, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(
      `Could not fetch the yt-dlp binary from GitHub (HTTP ${res.status}).`
    );
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, buffer);
  fs.chmodSync(target, 0o755);
  preparedPaths.set(target, target);
  return target;
}

export async function resolveYtDlpBinary(): Promise<string> {
  // 1. The binary vendored in bin/ (fetched by the postinstall script).
  for (const file of candidatePaths('bin', 'yt-dlp')) {
    try {
      return ensureExecutable(file);
    } catch {
      // Try the next candidate location.
    }
  }
  // 2. Already downloaded into /tmp during this instance's lifetime.
  const cached = preparedPaths.get('yt-dlp:downloaded');
  if (cached) return cached;
  // 3. Last resort: download it now (~41 MB, one-off per instance).
  const downloaded = await downloadYtDlpToTmp();
  preparedPaths.set('yt-dlp:downloaded', downloaded);
  return downloaded;
}

export function resolveFfmpegBinary(): string {
  // 1. The ffmpeg-static npm package (its install script downloads the binary).
  if (ffmpegStatic) {
    try {
      return ensureExecutable(ffmpegStatic);
    } catch {
      // Fall through to the vendored copy.
    }
  }
  // 2. A plain binary vendored in bin/.
  for (const file of candidatePaths('bin', 'ffmpeg')) {
    try {
      return ensureExecutable(file);
    } catch {
      // Try the next candidate location.
    }
  }
  // 3. A gzip-compressed binary vendored in bin/ as `ffmpeg-gz` (compressed
  // because the raw binary is far too large to keep around), inflated to /tmp
  // on first use.
  for (const file of candidatePaths('bin', 'ffmpeg-gz')) {
    try {
      return ensureExecutable(file);
    } catch {
      // Try the next candidate location.
    }
  }
  // 4. Last resort: whatever ffmpeg is on the PATH.
  return 'ffmpeg';
}

const COMMON_ARGS = [
  '--no-playlist',
  '--no-warnings',
  '--socket-timeout',
  '15',
  '--retries',
  '3',
  // YouTube extraction needs a JavaScript runtime; yt-dlp only enables Deno by
  // default, so point it at the Node binary running this app.
  '--js-runtimes',
  `node:${process.execPath}`,
];

// Temp files are written to the hosting instance's memory-backed /tmp, so
// downloads must stay small there. On Vercel /tmp is real disk with room to
// spare. `--max-filesize` aborts cleanly at download start when the size is
// known, without excluding formats that don't report one.
const ON_VERCEL = process.env.VERCEL === '1';
const SIZE_CAP = ON_VERCEL ? '450M' : '24M';

function errorFromStderr(stderr: string): string {
  if (/sign in to confirm|not a bot/i.test(stderr)) {
    return 'YouTube is blocking this server’s request. KDown now tries a BgUtils PO Token, but tokens cannot bypass every datacenter IP check. Try again later.';
  }
  const lines = stderr.split('\n').filter(Boolean);
  const errorLine = lines.find((line) => line.startsWith('ERROR:'));
  const text = (errorLine ?? lines[lines.length - 1] ?? '')
    .replace(/^ERROR:\s*/i, '')
    .slice(0, 300)
    .trim();
  return text.length > 0 ? text : 'yt-dlp failed to process that link.';
}

function formatBytesNumber(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(0)} MB`;
}

function toFormatOption(f: YtDlpFormat): FormatOption {
  const parts: string[] = [];
  if (f.height) parts.push(`${f.height}p`);
  if (f.fps && f.fps > 35) parts.push(`${Math.round(f.fps)}fps`);
  const size = formatBytesNumber(f.filesize ?? f.filesize_approx ?? null);
  if (size) parts.push(size);
  return {
    id: String(f.format_id),
    label: parts.length > 0 ? parts.join(' · ') : 'MP4',
    height: f.height ?? null,
    filesize: f.filesize ?? f.filesize_approx ?? null,
  };
}

/**
 * Only single-file formats that already contain both video and audio are
 * offered, so the video stream can be piped through untouched. If a platform
 * (e.g. YouTube) serves no combined format at all, the download falls back to
 * `bv*+ba`, which merges the streams with the bundled ffmpeg.
 */
function mapInfo(info: YtDlpInfo): PreviewInfo {
  const combined = (info.formats ?? []).filter(
    (f) =>
      f.format_id &&
      f.vcodec &&
      f.vcodec !== 'none' &&
      f.acodec &&
      f.acodec !== 'none'
  );
  const byHeight = new Map<number, YtDlpFormat>();
  for (const f of combined) {
    const key = f.height ?? 0;
    const current = byHeight.get(key);
    if (
      !current ||
      (f.filesize ?? f.filesize_approx ?? 0) >
        (current.filesize ?? current.filesize_approx ?? 0)
    ) {
      byHeight.set(key, f);
    }
  }
  const options = [...byHeight.values()]
    .filter((f) => (f.height ?? 0) > 0)
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
    .map(toFormatOption);

  const formats: FormatOption[] = [
    { id: 'best', label: 'Best available', height: null, filesize: null },
    ...options,
  ];

  return {
    id: info.id ?? '',
    title: info.title ?? 'Untitled',
    thumbnail: info.thumbnail ?? null,
    duration: info.duration ?? null,
    uploader: info.uploader ?? null,
    formats,
  };
}

function runCapture(
  bin: string,
  args: string[],
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      if (stdout.length > 8_000_000) child.kill('SIGKILL');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 8_000) stderr = stderr.slice(-8_000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      console.log('yt-dlp exit', code, child.signalCode, stderr.slice(-2000));
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/** Run `yt-dlp -J` and map the result to what the preview card needs. */
async function publicPreview(url: string): Promise<PreviewInfo | null> {
  const link = new URL(url);
  const id = link.hostname === 'youtu.be' ? link.pathname.split('/')[1]
    : link.searchParams.get('v') ?? link.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
  if (!id || !/^[\w-]{11}$/.test(id)) return null;
  const query = new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: 'json' });
  const res = await fetch(`https://www.youtube.com/oembed?${query}`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data.title) return null;
  return mapInfo({ id, title: data.title, thumbnail: data.thumbnail_url, uploader: data.author_name });
}

const previews = new Map<string, Promise<PreviewInfo>>();

export async function resolveInfo(url: string): Promise<PreviewInfo> {
  if (!isYouTubeUrl(url)) return extractInfo(url);
  const existing = previews.get(url);
  if (existing) return existing;
  const pending = extractInfo(url).catch(async (err) => {
    const preview = await publicPreview(url).catch(() => null);
    if (preview) return preview;
    throw err;
  });
  previews.set(url, pending);
  try {
    const info = await pending;
    setTimeout(() => previews.delete(url), 60_000);
    return info;
  } catch (err) {
    previews.delete(url);
    throw err;
  }
}

async function extractInfo(url: string): Promise<PreviewInfo> {
  return withYouTubeSlot(url, async () => {
    const bin = await resolveYtDlpBinary();
    const ffmpeg = resolveFfmpegBinary();
    const youtubeOptions = youtubeOptionsFor(url);
    const baseArgs = [
      '-J',
      '--skip-download',
      '--ffmpeg-location',
      ffmpeg,
      ...COMMON_ARGS,
      ...youtubeOptions.args,
      '--',
      url,
    ];
    let { code, stdout, stderr } = await runCapture(bin, baseArgs, 90_000);
    // If the PO-token-enabled mweb client fails, retry yt-dlp's legacy clients.
    if ((code !== 0 || !stdout.trim()) && youtubeOptions.usesProvider) {
      ({ code, stdout, stderr } = await runCapture(
        bin,
        [
          '-J',
          '--skip-download',
          '--ffmpeg-location',
          ffmpeg,
          ...COMMON_ARGS,
          ...youtubeOptions.fallbackArgs,
          '--',
          url,
        ],
        90_000
      ));
    }
    if (code !== 0 || !stdout.trim()) {
      throw new Error(errorFromStderr(stderr));
    }
    try {
      return mapInfo(JSON.parse(stdout) as YtDlpInfo);
    } catch {
      throw new Error('Could not read the media details for that link.');
    }
  });
}

/**
 * Spawn yt-dlp so it writes the video straight to stdout. Only used for
 * single-file combined formats (no postprocessing, no merging) — yt-dlp cannot
 * postprocess or merge when its output target is stdout, so anything needing
 * ffmpeg goes through buildMediaFile() instead.
 */
export async function startStreamDownload(
  url: string,
  format?: string
): Promise<ChildProcessWithoutNullStreams> {
  const release = await acquireYouTubeSlot(url);
  try {
    const bin = await resolveYtDlpBinary();
    const ffmpeg = resolveFfmpegBinary();
    const youtubeOptions = youtubeOptionsFor(url);
    const args: string[] = [
      '--quiet',
      '--no-progress',
      '--ffmpeg-location',
      ffmpeg,
      ...COMMON_ARGS,
      ...youtubeOptions.args,
      '-f',
      format && format !== 'best' ? format : 'b',
      '-o',
      '-',
      '--',
      url,
    ];
    const child = spawn(bin, args);
    child.once('close', release);
    child.once('error', release);
    return child;
  } catch (err) {
    release();
    throw err;
  }
}

export type BuiltMedia = {
  filePath: string;
  dir: string;
};

function cleanupDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Directory already gone.
  }
}

function findOutputFile(dir: string, mode: 'video' | 'audio'): string | null {
  const ext = mode === 'audio' ? '.mp3' : '.mp4';
  const preferred = path.join(dir, `media${ext}`);
  if (fs.existsSync(preferred)) return preferred;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(ext) && !f.endsWith('.part'));
  return files.length > 0 ? path.join(dir, files[0]) : null;
}

/**
 * yt-dlp cannot postprocess or merge when writing to stdout, so audio
 * extraction (MP3) and video merging run against a temp file in /tmp instead;
 * the finished file is streamed to the response afterwards.
 */
export async function buildMediaFile(
  url: string,
  mode: 'video' | 'audio',
  format?: string
): Promise<BuiltMedia> {
  const bin = await resolveYtDlpBinary();
  const ffmpeg = resolveFfmpegBinary();
  const youtubeOptions = youtubeOptionsFor(url);
  const dir = path.join(
    os.tmpdir(),
    `reelgrab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  fs.mkdirSync(dir, { recursive: true });
  const outBase = path.join(dir, 'media');
  const buildArgs = (extractorArgs: string[]): string[] => {
    const attemptArgs: string[] = [
      '--quiet',
      '--no-progress',
      '--ffmpeg-location',
      ffmpeg,
      ...COMMON_ARGS,
      ...extractorArgs,
      '--max-filesize',
      SIZE_CAP,
      '-o',
      `${outBase}.%(ext)s`,
    ];
    if (mode === 'audio') {
      attemptArgs.push('-x', '--audio-format', 'mp3', '--audio-quality', '0', '-f', 'ba/b');
    } else {
      // Merging is the fallback for platforms without combined formats (mainly
      // YouTube); keep it to 720p so the temp file stays modest.
      attemptArgs.push('-f', 'bv*[height<=720]+ba/b', '--merge-output-format', 'mp4');
    }
    attemptArgs.push('--', url);
    return attemptArgs;
  };

  const release = await acquireYouTubeSlot(url);
  return new Promise((resolve, reject) => {
    const runAttempt = (attemptArgs: string[], canFallback: boolean) => {
      const child = spawn(bin, attemptArgs);
      let stderr = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, 180_000);
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-4_000);
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        cleanupDir(dir);
        release();
        reject(err);
      });
      child.on('close', () => {
        clearTimeout(timer);
        if (timedOut) {
          cleanupDir(dir);
          release();
          reject(new Error('The download took too long — try a shorter video.'));
          return;
        }
        const filePath = findOutputFile(dir, mode);
        if (!filePath && canFallback) {
          cleanupDir(dir);
          fs.mkdirSync(dir, { recursive: true });
          runAttempt(buildArgs(youtubeOptions.fallbackArgs), false);
          return;
        }
        if (!filePath) {
          cleanupDir(dir);
          release();
          reject(new Error(errorFromStderr(stderr)));
          return;
        }
        release();
        resolve({ filePath, dir });
      });
    };

    runAttempt(buildArgs(youtubeOptions.args), youtubeOptions.usesProvider);
  });
}
