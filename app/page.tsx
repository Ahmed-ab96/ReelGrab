'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { safeFilename } from '@/lib/filename';

type FormatOption = {
  id: string;
  label: string;
  height: number | null;
  filesize: number | null;
};

type PreviewInfo = {
  id: string;
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  formats: FormatOption[];
};

type Mode = 'video' | 'audio';

type DownloadState =
  | { status: 'idle' }
  | { status: 'active'; received: number }
  | { status: 'done'; received: number }
  | { status: 'error' };

function detectPlatform(url: string): string | null {
  try {
    const host = new URL(url.trim()).hostname.replace(/^www\./, '').toLowerCase();
    if (/(^|\.)tiktok\.com$/.test(host)) return 'TikTok';
    if (/(^|\.)instagram\.com$/.test(host)) return 'Instagram Reels';
    if (/(^|\.)youtube\.com$/.test(host) || host === 'youtu.be') {
      return 'YouTube Shorts';
    }
    return null;
  } catch {
    return null;
  }
}

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds < 1) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

// The free hosting tier stops the app's container while it is idle, so the
// first request after a pause can come back as an opaque edge error (502/503/
// 504) with no JSON body. Retrying briefly usually gets through.
const TRANSIENT_STATUS = new Set([502, 503, 504]);

async function fetchRetryingOnWakeUp(
  input: string,
  init?: RequestInit
): Promise<Response> {
  let res = await fetch(input, init);
  for (let attempt = 0; attempt < 3 && TRANSIENT_STATUS.has(res.status); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
    res = await fetch(input, init);
  }
  return res;
}

function unavailableMessage(status: number, fallback: string): string {
  return status >= 500
    ? `The server was briefly unavailable (${status}) — try again in a moment.`
    : fallback;
}

export default function Home() {
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<PreviewInfo | null>(null);
  const [mode, setMode] = useState<Mode>('video');
  const [formatId, setFormatId] = useState('best');
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadState>({ status: 'idle' });
  const [origin, setOrigin] = useState('');
  // The finished video, kept so it can be handed to the iOS share sheet
  // ("Save Video" puts it straight into Photos instead of Files).
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      const probe = new File(['x'], 'probe.txt', { type: 'text/plain' });
      setCanShareFiles(
        typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [probe] })
      );
    } catch {
      setCanShareFiles(false);
    }
  }, []);

  const platform = useMemo(
    () => (url.trim() ? detectPlatform(url) : null),
    [url]
  );

  // Preview links only open for the owner's FreeMilk account, so a shortcut
  // saved from one cannot reach the API until the app is published publicly.
  const isPrivatePreview = /^https?:\/\/[^/]+--preview\.freemilk\.app$/.test(
    origin
  );

  const handlePaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setPreview(null);
        setError(null);
        setDownload({ status: 'idle' });
      }
    } catch {
      // Clipboard access was denied — the user can paste manually.
    }
  }, []);

  const handleResolve = useCallback(async () => {
    const value = url.trim();
    if (!value || resolving) return;
    setResolving(true);
    setError(null);
    setPreview(null);
    try {
      const res = await fetchRetryingOnWakeUp('/api/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: value }),
      });
      const data = (await res.json().catch(() => null)) as
        | (PreviewInfo & { error?: string })
        | null;
      if (!res.ok || !data || data.error) {
        throw new Error(
          data?.error ??
            unavailableMessage(
              res.status,
              `Could not fetch that link (${res.status}).`
            )
        );
      }
      setPreview(data);
      setFormatId('best');
      setShareFile(null);
      setDownload({ status: 'idle' });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResolving(false);
    }
  }, [url, resolving]);

  const handleDownload = useCallback(async () => {
    if (!preview || download.status === 'active') return;
    const params = new URLSearchParams({ url: url.trim(), mode });
    if (mode === 'video' && formatId !== 'best') params.set('format', formatId);
    if (preview.title) params.set('title', preview.title);

    setDownload({ status: 'active', received: 0 });
    setError(null);
    try {
      const res = await fetchRetryingOnWakeUp(`/api/download?${params.toString()}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(
          data?.error ??
            unavailableMessage(res.status, `Download failed (${res.status}).`)
        );
      }
      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('This browser does not support streaming downloads.');
      }

      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          setDownload({ status: 'active', received });
        }
      }
      if (received === 0) {
        throw new Error('The download came back empty — try again shortly.');
      }

      const blob = new Blob(chunks as BlobPart[], {
        type: mode === 'audio' ? 'audio/mpeg' : 'video/mp4',
      });
      const filename = safeFilename(
        preview.title,
        mode === 'audio' ? 'mp3' : 'mp4'
      );
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setShareFile(
        mode === 'video' && canShareFiles
          ? new File([blob], filename, { type: 'video/mp4' })
          : null
      );
      setDownload({ status: 'done', received });
    } catch (err) {
      setError((err as Error).message);
      setDownload({ status: 'idle' });
    }
  }, [preview, download.status, url, mode, formatId, canShareFiles]);

  const handleSaveToPhotos = useCallback(async () => {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile] });
    } catch {
      // The share sheet was dismissed, or sharing was refused.
    }
  }, [shareFile]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-10 pt-12">
      <header className="mb-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-rose-500 text-2xl shadow-lg shadow-fuchsia-500/25">
          ▶
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">ReelGrab</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Paste a link — grab the video, or just the audio.
        </p>
      </header>

      <section className="rounded-3xl border border-neutral-800 bg-neutral-900/60 p-4">
        <div className="flex items-center gap-2 rounded-2xl border border-neutral-800 bg-neutral-950 px-4 py-3 focus-within:border-fuchsia-500/60">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleResolve();
            }}
            placeholder="TikTok, Reels or Shorts link…"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-500"
          />
          <button
            onClick={handlePaste}
            className="shrink-0 rounded-lg bg-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-300 active:bg-neutral-700"
          >
            Paste
          </button>
        </div>

        <p className="mt-3 text-xs text-neutral-500">
          {platform ? (
            <span className="inline-flex items-center rounded-full bg-neutral-800 px-2 py-0.5 text-neutral-300">
              {platform}
            </span>
          ) : (
            'Supports TikTok · Instagram Reels · YouTube Shorts'
          )}
        </p>

        <button
          onClick={handleResolve}
          disabled={!url.trim() || resolving}
          className="mt-4 w-full rounded-2xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-rose-500 py-3 text-sm font-semibold text-white shadow-lg shadow-fuchsia-500/20 disabled:opacity-40"
        >
          {resolving ? 'Fetching preview…' : 'Fetch preview'}
        </button>
      </section>

      {error && (
        <p className="mt-4 rounded-2xl border border-rose-900/60 bg-rose-950/40 px-4 py-3 text-xs text-rose-300">
          {error}
        </p>
      )}

      {preview && (
        <section className="mt-6 rounded-3xl border border-neutral-800 bg-neutral-900/60 p-4">
          <div className="relative overflow-hidden rounded-2xl bg-neutral-950">
            {preview.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview.thumbnail}
                alt=""
                className="aspect-video w-full object-cover"
              />
            ) : (
              <div className="flex aspect-video w-full items-center justify-center text-3xl text-neutral-700">
                ▶
              </div>
            )}
            <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium">
              {formatDuration(preview.duration)}
            </span>
          </div>
          <h2 className="mt-3 line-clamp-2 text-sm font-medium leading-5">
            {preview.title}
          </h2>
          {preview.uploader && (
            <p className="mt-0.5 text-xs text-neutral-500">{preview.uploader}</p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-neutral-950 p-1">
            {(['video', 'audio'] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => {
                  setMode(m);
                  setShareFile(null);
                }}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  mode === m ? 'bg-neutral-800 text-white' : 'text-neutral-400'
                }`}
              >
                {m === 'video' ? 'Video · MP4' : 'Audio · MP3'}
              </button>
            ))}
          </div>

          {mode === 'video' ? (
            <label className="mt-3 block">
              <span className="text-xs text-neutral-500">Quality</span>
              <select
                value={formatId}
                onChange={(e) => setFormatId(e.target.value)}
                className="mt-1 w-full appearance-none rounded-2xl border border-neutral-800 bg-neutral-950 px-4 py-3 text-sm outline-none"
              >
                {preview.formats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                    {f.filesize ? ` · ${formatBytes(f.filesize)}` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="mt-3 rounded-2xl border border-neutral-800 bg-neutral-950 px-4 py-3 text-xs text-neutral-400">
              Extracted as MP3 at the best available quality.
            </p>
          )}

          <button
            onClick={handleDownload}
            disabled={download.status === 'active'}
            className="mt-4 w-full rounded-2xl bg-white py-3 text-sm font-semibold text-neutral-950 active:bg-neutral-300 disabled:opacity-40"
          >
            {download.status === 'active'
              ? `Downloading · ${(download.received / (1024 * 1024)).toFixed(1)} MB`
              : mode === 'video'
                ? 'Download MP4'
                : 'Download MP3'}
          </button>
          {download.status === 'done' && (
            <p className="mt-2 text-center text-xs text-emerald-400">
              Downloaded — check your downloads.
            </p>
          )}
          {shareFile && (
            <>
              <button
                onClick={handleSaveToPhotos}
                className="mt-3 w-full rounded-2xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-rose-500 py-3 text-sm font-semibold text-white active:opacity-80"
              >
                Save to Photos
              </button>
              <p className="mt-2 text-center text-[11px] leading-4 text-neutral-500">
                Opens the share sheet — tap Save Video to put it in Photos.
              </p>
            </>
          )}
        </section>
      )}

      {origin && (
        <section className="mt-6 rounded-3xl border border-neutral-800 bg-neutral-900/60 p-4">
          <h2 className="text-sm font-semibold">Save from the Share Sheet</h2>
          <p className="mt-1 text-xs text-neutral-400">
            Add ReelGrab to Shortcuts once — then share any TikTok or Reel and
            tap ReelGrab to save it straight to Photos.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={`${origin}/api/shortcut/reelgrab-video.shortcut?mode=video`}
              download="ReelGrab Video.shortcut"
              className="rounded-2xl bg-neutral-800 py-2.5 text-center text-xs font-semibold active:bg-neutral-700"
            >
              Add Video Shortcut
            </a>
            <a
              href={`${origin}/api/shortcut/reelgrab-audio.shortcut?mode=audio`}
              download="ReelGrab Audio.shortcut"
              className="rounded-2xl bg-neutral-800 py-2.5 text-center text-xs font-semibold active:bg-neutral-700"
            >
              Add Audio Shortcut
            </a>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-neutral-500">
            Downloads a signed shortcut file. Open it from your downloads, tap
            Add Shortcut, and ReelGrab appears in the share sheet. If nothing
            downloads, open this page in Safari.
          </p>
          {isPrivatePreview && (
            <p className="mt-2 rounded-2xl border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-[11px] leading-4 text-amber-300">
              You are on the private preview link, which only your FreeMilk
              account can open — a shortcut saved from here cannot reach it.
              Publish the app (Project Details → Publish) or deploy to Vercel,
              then add the shortcut from that public page.
            </p>
          )}
        </section>
      )}

      <footer className="mt-auto pt-10 text-center text-[11px] leading-4 text-neutral-600">
        For personal use only. No accounts, no ads — everything runs on free
        hosting.
      </footer>
    </main>
  );
}
