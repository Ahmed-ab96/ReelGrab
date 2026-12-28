import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import {
  buildMediaFile,
  resolveFfmpegBinary,
  startStreamDownload,
  type BuiltMedia,
} from './ytdlp';

function cleanupDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Directory already gone.
  }
}

async function downloadCombinedVideo(
  url: string,
  format?: string
): Promise<BuiltMedia> {
  const dir = path.join(
    os.tmpdir(),
    `reelgrab-photos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'source.media');

  try {
    const child = await startStreamDownload(url, format);
    let stderr = '';
    let timedOut = false;
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4_000);
    });
    const childResult = new Promise<{
      code: number | null;
      error?: Error;
    }>((resolve) => {
      child.once('error', (error) => {
        child.stdout.destroy(error);
        resolve({ code: null, error });
      });
      child.once('close', (code) => resolve({ code }));
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 180_000);

    let result: { code: number | null; error?: Error };
    try {
      [, result] = await Promise.all([
        pipeline(child.stdout, fs.createWriteStream(filePath)),
        childResult,
      ]);
    } catch (err) {
      child.kill('SIGKILL');
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (timedOut) {
      throw new Error('The download took too long — try a shorter video.');
    }
    if (
      result.error ||
      result.code !== 0 ||
      !fs.existsSync(filePath) ||
      fs.statSync(filePath).size === 0
    ) {
      throw result.error ?? new Error(stderr.trim() || 'Could not download a combined video format.');
    }
    return { filePath, dir };
  } catch (err) {
    cleanupDir(dir);
    throw err;
  }
}

function transcodeVideo(
  inputPath: string,
  outputPath: string,
  ffmpeg: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    let stderr = '';
    let timedOut = false;
    const child = spawn(ffmpeg, [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-sn',
      '-dn',
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      outputPath,
    ]);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 100_000);
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4_000);
    });
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error('Video conversion took too long — try a shorter video.'));
      } else if (code !== 0 || !fs.existsSync(outputPath)) {
        reject(new Error(stderr.trim() || 'Could not convert the video for Photos.'));
      } else {
        resolve();
      }
    });
  });
}

export async function buildPhotosCompatibleVideo(
  url: string,
  format?: string
): Promise<BuiltMedia> {
  let media: BuiltMedia;
  try {
    media = await downloadCombinedVideo(url, format);
  } catch {
    media = await buildMediaFile(url, 'video', format);
  }

  const outputPath = path.join(media.dir, 'photos-compatible.mp4');
  try {
    await transcodeVideo(media.filePath, outputPath, resolveFfmpegBinary());
    fs.rmSync(media.filePath, { force: true });
    return { filePath: outputPath, dir: media.dir };
  } catch (err) {
    cleanupDir(media.dir);
    throw err;
  }
}
