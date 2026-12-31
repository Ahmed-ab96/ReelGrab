import fs from 'fs';
import { Readable } from 'stream';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import { contentDispositionValue, mediaFilename } from '@/lib/filename';
import { allowRequest } from '@/lib/ratelimit';
import { assertPublicHttpUrl } from '@/lib/url';
import { buildMediaFile, resolveInfo, startStreamDownload } from '@/lib/ytdlp';
import { buildPhotosCompatibleVideo } from '@/lib/photos-video';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const FORMAT_ID_PATTERN = /^[A-Za-z0-9_.+-]{1,64}$/;

type Outcome =
  | { kind: 'data'; chunk: Buffer }
  | { kind: 'exited' }
  | { kind: 'pending' };

/**
 * yt-dlp spends a while on metadata before the first byte of media arrives.
 * Wait for either that first chunk, an early exit (so failures surface as a
 * JSON error instead of an empty file), or a timeout — then start streaming.
 */
function waitForOutcome(
  child: ChildProcessWithoutNullStreams
): Promise<Outcome> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ kind: 'pending' }), 45_000);
    child.stdout.once('data', (chunk: Buffer) => {
      clearTimeout(timer);
      resolve({ kind: 'data', chunk });
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ kind: 'exited' });
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ kind: 'exited' });
    });
  });
}

function childStreamResponse(
  child: ChildProcessWithoutNullStreams,
  firstChunk: Buffer | null,
  headers: Record<string, string>
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (firstChunk) controller.enqueue(new Uint8Array(firstChunk));
      child.stdout.on('data', (chunk: Buffer) => {
        controller.enqueue(new Uint8Array(chunk));
      });
      child.on('close', (code) => {
        try {
          // A non-zero (or killed) exit means the file is incomplete: abort
          // the response so the client sees a failed download.
          if (code === 0) controller.close();
          else controller.error(new Error('The download failed partway.'));
        } catch {
          // Stream already closed by the client.
        }
      });
      child.on('error', (err) => {
        try {
          controller.error(err);
        } catch {
          // Stream already closed by the client.
        }
      });
    },
    cancel() {
      child.kill('SIGKILL');
    },
  });
  return new Response(stream, { headers });
}

function fileResponse(
  media: { filePath: string; dir: string },
  headers: Record<string, string>
): Response {
  const fileStream = fs.createReadStream(media.filePath);
  const cleanup = () => {
    try {
      fs.rmSync(media.dir, { recursive: true, force: true });
    } catch {
      // Directory already gone.
    }
  };
  fileStream.on('close', cleanup);
  fileStream.on('error', cleanup);
  const size = fs.statSync(media.filePath).size;
  return new Response(
    Readable.toWeb(fileStream) as ReadableStream<Uint8Array>,
    { headers: { ...headers, 'Content-Length': String(size) } }
  );
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  let url = (searchParams.get('url') ?? '').trim();
  const mode = searchParams.get('mode') === 'audio' ? 'audio' : 'video';
  const format = searchParams.get('format') ?? undefined;
  const title = searchParams.get('title') ?? '';

  // One download per IP per 10 seconds, to keep the free allowance sane.
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  const channel =
    request.headers.get('x-reelgrab-shortcut') === '1' ? 'shortcut' : 'web';
  const gate = allowRequest(ip, channel);
  if (!gate.ok) {
    return Response.json(
      {
        error: `Easy there — one download every 10 seconds. Try again in ${gate.retryAfter}s.`,
      },
      { status: 429, headers: { 'Retry-After': String(gate.retryAfter) } }
    );
  }

  try {
    url = assertPublicHttpUrl(url).href;
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
  if (format && !FORMAT_ID_PATTERN.test(format)) {
    return Response.json({ error: 'Invalid format id.' }, { status: 400 });
  }

  let downloadTitle = title;
  if (channel === 'shortcut' && !downloadTitle) {
    try {
      downloadTitle = (await resolveInfo(url)).title;
    } catch (err) {
      return Response.json(
        { error: (err as Error).message || 'Could not read the media details for that link.' },
        { status: 422 }
      );
    }
  }

  const ext = mode === 'audio' ? 'mp3' : 'mp4';
  const headers: Record<string, string> = {
    'Content-Type': mode === 'audio' ? 'audio/mpeg' : 'video/mp4',
    'Content-Disposition': contentDispositionValue(mediaFilename(downloadTitle, ext)),
    'Cache-Control': 'no-store',
  };

  let stderrTail = '';

  // Stream only a combined H.264/AAC MP4 directly. Other formats go through
  // ffmpeg so the resulting file is compatible with iOS Photos.
  if (mode === 'video' && (!format || format === 'best')) {
    const child = await startStreamDownload(
      url,
      'b[ext=mp4][vcodec^=avc1][acodec^=mp4a]'
    );
    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-4_000);
    });
    const outcome = await waitForOutcome(child);
    if (outcome.kind !== 'exited') {
      return childStreamResponse(
        child,
        outcome.kind === 'data' ? outcome.chunk : null,
        headers
      );
    }
    // No Photos-compatible combined format is available (or streaming failed
    // before sending bytes) — download to a temp file and transcode below.
  }

  try {
    const media =
      mode === 'video'
        ? await buildPhotosCompatibleVideo(
            url,
            format && format !== 'best' ? format : undefined
          )
        : await buildMediaFile(url, mode, format);
    return fileResponse(media, headers);
  } catch (err) {
    // 422 rather than a 5xx: the hosting edge replaces origin 5xx responses
    // with its own opaque error page, hiding the real message from the UI.
    return Response.json(
      {
        error:
          (err as Error).message ||
          stderrTail.trim() ||
          'yt-dlp failed for that link.',
      },
      { status: 422 }
    );
  }
}
