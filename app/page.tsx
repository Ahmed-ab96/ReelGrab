'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { mediaFilename } from '@/lib/filename';
import { APP_NAME } from '@/lib/app-config';
import ThemeToggle from './theme-toggle';
import { translations, type Language } from './translations';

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
  | { status: 'active'; phase: 'preparing'; startedAt: number }
  | {
      status: 'active';
      phase: 'transferring';
      received: number;
      totalBytes: number | null;
      startedAt: number;
    }
  | { status: 'done'; received: number; elapsedSeconds: number }
  | { status: 'error' };

function detectPlatform(url: string): string | null {
  try {
    const host = new URL(url.trim()).hostname.replace(/^www\./, '').toLowerCase();
    if (/(^|\.)tiktok\.com$/.test(host)) return 'TikTok';
    if (/(^|\.)instagram\.com$/.test(host)) return 'Instagram';
    if (/(^|\.)youtube\.com$/.test(host) || host === 'youtu.be') return 'YouTube';
    if (
      /(^|\.)facebook\.com$/.test(host) ||
      /(^|\.)fb\.watch$/.test(host) ||
      /(^|\.)fb\.com$/.test(host)
    ) {
      return 'Facebook';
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

function formatTransferSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return formatBytes(bytes) || '0 MB';
}

function formatClock(seconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
    : `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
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

function unavailableMessage(
  status: number,
  fallback: string,
  language: Language
): string {
  return status >= 500
    ? translations[language].serverUnavailable.replace('{status}', String(status))
    : fallback;
}

function localizeServerError(message: string, language: Language): string {
  if (language === 'en') return message;
  const t = translations[language];
  const retry = message.match(/Try again in (\d+)s\.$/);
  if (retry && message.startsWith('Easy there')) {
    return t.errorTooManyRequests.replace('{seconds}', retry[1]);
  }
  const known: Record<string, string> = {
    'That does not look like a valid link.': t.errorInvalidLink,
    'Only http(s) links are supported.': t.errorHttpOnly,
    'That link points somewhere this app cannot fetch from.': t.errorUnsafeLink,
    'Paste a video link first.': t.errorMissingLink,
    'Invalid format id.': t.errorInvalidFormat,
    'Could not read the media details for that link.': t.errorMediaInfo,
  };
  return known[message] ?? `${t.errorDetailsPrefix}${message}`;
}

export default function Home() {
  const [url, setUrl] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [languageReady, setLanguageReady] = useState(false);
  const t = translations[language];
  const [preview, setPreview] = useState<PreviewInfo | null>(null);
  const [mode, setMode] = useState<Mode>('video');
  const [formatId, setFormatId] = useState('best');
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadState>({ status: 'idle' });
  const [clock, setClock] = useState(0);
  const activeStartedAt = download.status === 'active' ? download.startedAt : null;
  const [origin, setOrigin] = useState('');
  // The finished video, kept so it can be handed to the iOS share sheet
  // ("Save Video" puts it straight into Photos instead of Files).
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);

  useEffect(() => {
    if (activeStartedAt === null) return;
    const tick = () => setClock(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeStartedAt]);

  useEffect(() => {
    try {
      setLanguage(window.localStorage.getItem('reelgrab-language') === 'ckb' ? 'ckb' : 'en');
    } catch {
      setLanguage('en');
    }
    setLanguageReady(true);
  }, []);

  useEffect(() => {
    if (!languageReady) return;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ckb' ? 'rtl' : 'ltr';
    document.title = t.pageTitle;
    try {
      window.localStorage.setItem('reelgrab-language', language);
    } catch {
      // Private browsing — the choice just won't persist.
    }
  }, [language, languageReady, t.pageTitle]);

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
  const isPrivatePreview =
    !origin ||
    /^https?:\/\/[^/]+--preview\.freemilk\.app$/.test(origin);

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
          data?.error
            ? localizeServerError(data.error, language)
            : unavailableMessage(
                res.status,
                `${t.resolveFailed} (${res.status}).`,
                language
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
  }, [url, resolving, language]);

  const handleDownload = useCallback(async () => {
    if (!preview || download.status === 'active') return;
    const params = new URLSearchParams({ url: url.trim(), mode });
    if (mode === 'video' && formatId !== 'best') params.set('format', formatId);
    if (preview.title) params.set('title', preview.title);

    const startedAt = Date.now();
    setClock(startedAt);
    setDownload({ status: 'active', phase: 'preparing', startedAt });
    setError(null);
    try {
      const res = await fetchRetryingOnWakeUp(`/api/download?${params.toString()}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(
          data?.error
            ? localizeServerError(data.error, language)
            : unavailableMessage(res.status, `${t.downloadFailed} (${res.status}).`, language)
        );
      }
      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error(t.unsupportedStreaming);
      }
      const parsedLength = Number(res.headers.get('Content-Length'));
      const totalBytes = Number.isFinite(parsedLength) && parsedLength > 0
        ? parsedLength
        : null;
      setDownload({
        status: 'active',
        phase: 'transferring',
        received: 0,
        totalBytes,
        startedAt,
      });

      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          setDownload({
            status: 'active',
            phase: 'transferring',
            received,
            totalBytes,
            startedAt,
          });
        }
      }
      if (received === 0) {
        throw new Error(t.emptyDownload);
      }

      const blob = new Blob(chunks as BlobPart[], {
        type: mode === 'audio' ? 'audio/mpeg' : 'video/mp4',
      });
      const filename = mediaFilename(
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
      setDownload({
        status: 'done',
        received,
        elapsedSeconds: (Date.now() - startedAt) / 1000,
      });
    } catch (err) {
      setError((err as Error).message);
      setDownload({ status: 'idle' });
    }
  }, [preview, download.status, url, mode, formatId, canShareFiles, language]);

  const handleSaveToPhotos = useCallback(async () => {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile] });
    } catch {
      // The share sheet was dismissed, or sharing was refused.
    }
  }, [shareFile]);

  const activeElapsedSeconds =
    download.status === 'active'
      ? Math.max(0, (clock - download.startedAt) / 1000)
      : 0;
  const progressPercent =
    download.status === 'active' &&
    download.phase === 'transferring' &&
    download.totalBytes !== null
      ? Math.min(100, Math.floor((download.received / download.totalBytes) * 100))
      : null;
  const estimatedRemainingSeconds =
    download.status === 'active' &&
    download.phase === 'transferring' &&
    download.totalBytes !== null &&
    download.received >= 64 * 1024 &&
    activeElapsedSeconds >= 2 &&
    download.received < download.totalBytes
      ? Math.ceil(
          (download.totalBytes - download.received) /
            (download.received / activeElapsedSeconds)
        )
      : null;

  return (
    <main className="min-h-dvh bg-[#f5f4f0] text-[#22231f] dark:bg-[#111210] dark:text-[#f2f1ec]">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pb-8 sm:px-8">
        <header className="flex items-center justify-between border-b border-black/[0.08] py-5 dark:border-white/[0.09]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-[15px] bg-[#f05a3c] text-white">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                <path d="M8 5.8c0-.78.86-1.26 1.53-.86l9.02 5.4a1 1 0 0 1 0 1.72l-9.02 5.4A1 1 0 0 1 8 16.6V5.8Z" />
              </svg>
            </div>
            <div>
              <p className="text-[15px] font-extrabold tracking-[0.12em]">{APP_NAME}</p>
              <p className="mt-0.5 text-[9px] font-semibold tracking-[0.2em] text-neutral-500 dark:text-neutral-400">{t.brandTagline}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 text-[11px] font-medium text-neutral-500 sm:inline-flex dark:text-neutral-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {t.freeToUse}
            </span>
            <button
              type="button"
              onClick={() => setLanguage((current) => current === 'en' ? 'ckb' : 'en')}
              aria-label={language === 'en' ? t.switchToSorani : t.switchToEnglish}
              title={language === 'en' ? t.switchToSorani : t.switchToEnglish}
              dir="auto"
              className="h-11 rounded-full border border-black/10 bg-white px-3 text-xs font-bold text-neutral-700 shadow-sm transition hover:bg-neutral-50 active:scale-95 dark:border-white/10 dark:bg-[#20211e] dark:text-neutral-200 dark:hover:bg-[#292a26]"
            >
              {t.languageButton}
            </button>
            <ThemeToggle language={language} />
          </div>
        </header>

        <div className="grid flex-1 gap-8 py-9 md:gap-12 md:py-14 lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,0.92fr)] lg:items-start">
          <section>
            <h1 className="max-w-xl text-[42px] font-semibold leading-[0.99] tracking-[-0.055em] sm:text-6xl">
              {t.headlineFirst}
              <br />
              <span className="text-[#f05a3c]">{t.headlineSecond}</span>
            </h1>
            <p className="mt-5 max-w-lg text-[15px] leading-6 text-neutral-600 dark:text-neutral-400">
              {t.introduction}
            </p>

            <section className="mt-8 rounded-[26px] border border-black/[0.08] bg-white p-4 shadow-[0_12px_35px_rgba(30,30,25,0.045)] sm:p-5 dark:border-white/[0.09] dark:bg-[#1a1b18] dark:shadow-none">
              <label htmlFor="media-url" className="mb-2 block text-[10px] font-bold tracking-[0.16em] text-neutral-500 dark:text-neutral-400">
                {t.videoLink}
              </label>
              <div className="flex items-center gap-2 rounded-[17px] border border-black/[0.09] bg-[#f8f8f6] px-3 py-2.5 transition focus-within:border-[#f05a3c] focus-within:ring-2 focus-within:ring-[#f05a3c]/10 dark:border-white/[0.1] dark:bg-[#131411]">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="ml-1 h-[18px] w-[18px] shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 13.5a4.5 4.5 0 0 0 6.36 0l3-3A4.5 4.5 0 0 0 13 4.14l-1.72 1.72" />
                  <path d="M14 10.5a4.5 4.5 0 0 0-6.36 0l-3 3A4.5 4.5 0 0 0 11 19.86l1.72-1.72" />
                </svg>
                <input
                  id="media-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleResolve();
                  }}
                  placeholder={t.urlPlaceholder}
                  dir="ltr"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-neutral-400 dark:placeholder:text-neutral-500"
                />
                <button
                  type="button"
                  onClick={handlePaste}
                  className="shrink-0 rounded-xl border border-black/[0.07] bg-white px-3 py-2 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50 active:scale-[0.98] dark:border-white/[0.08] dark:bg-[#22231f] dark:text-neutral-200 dark:hover:bg-[#2a2b26]"
                >
                  {t.paste}
                </button>
              </div>
              <div className="mt-3 flex min-h-6 flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                {platform && <span className="mr-1">{t.detectedSource}</span>}
                {platform ? (
                  <span className="rounded-full bg-[#f05a3c]/10 px-2.5 py-1 font-semibold text-[#bd412b] dark:text-[#ff9a81]">{platform}</span>
                ) : (
                  <>
                    <span className="rounded-full bg-black/[0.045] px-2.5 py-1 font-medium text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-300">TikTok</span>
                    <span className="rounded-full bg-black/[0.045] px-2.5 py-1 font-medium text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-300">Instagram</span>
                    <span className="rounded-full bg-black/[0.045] px-2.5 py-1 font-medium text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-300">YouTube</span>
                    <span className="rounded-full bg-black/[0.045] px-2.5 py-1 font-medium text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-300">Facebook</span>
                  </>
                )}
              </div>
              <button
                onClick={handleResolve}
                disabled={!url.trim() || resolving}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-[16px] bg-[#f05a3c] px-4 py-3.5 text-[13px] font-bold text-white transition hover:bg-[#dc4b30] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {resolving ? (
                  <>
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 animate-spin" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <circle cx="12" cy="12" r="9" className="opacity-30" />
                      <path d="M21 12a9 9 0 0 0-9-9" />
                    </svg>
                    {t.fetchingPreview}
                  </>
                ) : (
                  <>
                    {t.getPreview}
                    <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 ${language === 'ckb' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14m-6-6 6 6-6 6" />
                    </svg>
                  </>
                )}
              </button>
            </section>

            {error && !preview && (
              <p role="alert" className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] leading-5 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </p>
            )}

            <p className="mt-4 flex items-start gap-2 text-[11px] leading-5 text-neutral-500 dark:text-neutral-500">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3 4.5 6v5.5c0 4.4 3.2 7.6 7.5 9.5 4.3-1.9 7.5-5.1 7.5-9.5V6L12 3Z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              {t.permissionNotice}
            </p>
          </section>

          <aside className="space-y-4">
            {preview ? (
              <section className="overflow-hidden rounded-[26px] border border-black/[0.08] bg-white p-4 shadow-[0_12px_35px_rgba(30,30,25,0.045)] sm:p-5 dark:border-white/[0.09] dark:bg-[#1a1b18] dark:shadow-none">
                <div className="mb-4 flex items-center justify-between">
                  <p className="text-[10px] font-bold tracking-[0.16em] text-neutral-500 dark:text-neutral-400">{t.yourPreview}</p>
                  {platform && <span className="rounded-full bg-[#f05a3c]/10 px-2.5 py-1 text-[10px] font-semibold text-[#bd412b] dark:text-[#ff9a81]">{platform}</span>}
                </div>
                <div className="relative overflow-hidden rounded-[18px] bg-[#eeede9] dark:bg-[#111210]">
                  {preview.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview.thumbnail} alt="" className="aspect-video w-full object-cover" />
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center text-[#f05a3c]">
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/90 shadow-sm dark:bg-white/10">
                        <svg aria-hidden="true" viewBox="0 0 24 24" className="ml-0.5 h-6 w-6" fill="currentColor"><path d="M8 5.8c0-.78.86-1.26 1.53-.86l9.02 5.4a1 1 0 0 1 0 1.72l-9.02 5.4A1 1 0 0 1 8 16.6V5.8Z" /></svg>
                      </div>
                    </div>
                  )}
                  <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-black/75 px-2 py-1 text-[11px] font-semibold text-white">{formatDuration(preview.duration)}</span>
                </div>
                <h2 className="mt-4 line-clamp-2 text-[15px] font-semibold leading-5 tracking-[-0.02em]">{preview.title}</h2>
                {preview.uploader && <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{preview.uploader}</p>}

                <div className="mt-5 grid grid-cols-2 gap-1 rounded-[15px] bg-[#f1f0ec] p-1 dark:bg-[#111210]">
                  {(['video', 'audio'] as Mode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => {
                        setMode(m);
                        setShareFile(null);
                      }}
                      className={`rounded-xl py-2.5 text-xs font-semibold transition ${mode === m ? 'bg-white text-neutral-900 shadow-sm dark:bg-[#30312c] dark:text-white' : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-white'}`}
                    >
                      {m === 'video' ? 'Video · MP4' : 'Audio · MP3'}
                    </button>
                  ))}
                </div>

                {mode === 'video' ? (
                  <label className="mt-4 block">
                    <span className="text-[10px] font-bold tracking-[0.14em] text-neutral-500 dark:text-neutral-400">{t.quality}</span>
                    <select
                      value={formatId}
                      onChange={(e) => setFormatId(e.target.value)}
                      className="mt-2 w-full appearance-none rounded-[15px] border border-black/[0.09] bg-[#f8f8f6] px-4 py-3 text-[13px] outline-none transition focus:border-[#f05a3c] dark:border-white/[0.1] dark:bg-[#131411]"
                    >
                      {preview.formats.map((f) => (
                        <option key={f.id} value={f.id}>{f.label}{f.filesize ? ` · ${formatBytes(f.filesize)}` : ''}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="mt-4 rounded-[15px] border border-black/[0.07] bg-[#f8f8f6] px-4 py-3 text-xs leading-5 text-neutral-600 dark:border-white/[0.08] dark:bg-[#131411] dark:text-neutral-400">
                    {t.mp3Note}
                  </p>
                )}

                {error && preview && (
                  <p role="alert" dir="auto" className="mt-3 break-words rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] leading-5 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                    {error}
                  </p>
                )}

                <button
                  onClick={handleDownload}
                  disabled={download.status === 'active'}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-[15px] bg-[#22231f] px-4 py-3.5 text-[13px] font-bold text-white transition hover:bg-black active:scale-[0.99] disabled:cursor-wait disabled:opacity-60 dark:bg-[#f2f1ec] dark:text-[#22231f] dark:hover:bg-white"
                >
                  {download.status === 'active'
                    ? download.phase === 'preparing'
                      ? t.preparingDownload
                      : t.downloading
                    : mode === 'video'
                      ? t.downloadMp4
                      : t.downloadMp3}
                  {download.status !== 'active' && (
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M5 17v3h14v-3" /></svg>
                  )}
                </button>
                {download.status === 'active' && (
                  <div className="mt-3 rounded-[15px] border border-black/[0.07] bg-[#f8f8f6] p-3 dark:border-white/[0.08] dark:bg-[#131411]">
                    <div className="flex items-center justify-between gap-3 text-xs font-semibold">
                      <span aria-live="polite">
                        {download.phase === 'preparing' ? t.preparingDownload : t.downloading}
                      </span>
                      {progressPercent !== null && <span>{progressPercent}%</span>}
                    </div>
                    <div
                      role="progressbar"
                      aria-label={t.downloadProgress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPercent ?? undefined}
                      className="mt-2 h-2 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]"
                    >
                      {progressPercent === null ? (
                        <span aria-hidden="true" className="download-progress-indeterminate block h-full w-1/3 rounded-full bg-[#f05a3c]" />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="block h-full rounded-full bg-[#f05a3c] transition-[width] duration-300"
                          style={{ width: `${progressPercent}%` }}
                        />
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                      {download.phase === 'transferring' && (
                        <span>
                          {download.totalBytes === null
                            ? t.downloadedReceived.replace(
                                '{size}',
                                formatTransferSize(download.received)
                              )
                            : t.downloadedOf
                                .replace('{received}', formatTransferSize(download.received))
                                .replace('{total}', formatTransferSize(download.totalBytes))}
                        </span>
                      )}
                      <span>
                        {t.elapsedTime.replace('{time}', formatClock(activeElapsedSeconds))}
                      </span>
                    </div>
                    {estimatedRemainingSeconds !== null && (
                      <p className="mt-1 text-right text-[11px] text-neutral-600 dark:text-neutral-400">
                        {t.timeRemaining.replace(
                          '{time}',
                          formatClock(estimatedRemainingSeconds)
                        )}
                      </p>
                    )}
                  </div>
                )}
                {download.status === 'done' && (
                  <div role="status" className="mt-3 text-center">
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{t.downloadReady}</p>
                    <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                      {t.downloadCompletionDetails
                        .replace('{size}', formatTransferSize(download.received))
                        .replace('{time}', formatClock(download.elapsedSeconds))}
                    </p>
                  </div>
                )}
                {shareFile && (
                  <>
                    <button onClick={handleSaveToPhotos} className="mt-3 w-full rounded-[15px] border border-[#f05a3c]/30 bg-[#f05a3c]/[0.08] py-3 text-[13px] font-bold text-[#bd412b] transition hover:bg-[#f05a3c]/[0.13] dark:text-[#ff9a81]">{t.savePhotos}</button>
                    <p className="mt-2 text-center text-[11px] leading-4 text-neutral-500 dark:text-neutral-400">{t.shareSheetSaveNote}</p>
                  </>
                )}
              </section>
            ) : (
              <section className="rounded-[26px] bg-[#23241f] p-5 text-white sm:p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[10px] font-bold tracking-[0.16em] text-white/55">{t.shortcutSetup}</p>
                    <h2 className="mt-2 text-xl font-semibold leading-6 tracking-[-0.03em]">{t.addToShareSheet}</h2>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-[#f05a3c]">
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.7 10.7 6.6-4.4m-6.6 7 6.6 4.4" /></svg>
                  </div>
                </div>
                <p className="mt-2 text-[13px] leading-5 text-white/60">{t.shortcutIntro}</p>

                <div className="mt-5 space-y-2.5">
                  {[
                    ['01', t.shortcutStep1],
                    ['02', t.shortcutStep2],
                    ['03', t.shortcutStep3],
                  ].map(([number, label]) => (
                    <div key={number} className="flex items-center gap-3 rounded-[14px] border border-white/10 bg-white/[0.04] px-3 py-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#f05a3c] font-mono text-[9px] font-bold text-white">{number}</span>
                      <span className="text-[11px] font-medium leading-4 text-white/85">{label}</span>
                    </div>
                  ))}
                </div>

                {isPrivatePreview ? (
                  <p className="mt-4 rounded-[14px] border border-amber-300/30 bg-amber-400/10 px-3 py-2.5 text-[11px] leading-4 text-amber-200" role="note">
                    {t.privatePreviewNotice}
                  </p>
                ) : (
                  <>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <a href="/api/shortcut/reelgrab-video.shortcut?mode=video" download={`${APP_NAME} Video.shortcut`} className="rounded-[14px] bg-[#f05a3c] px-2 py-3 text-center text-[11px] font-bold text-white transition hover:bg-[#dc4b30]">{t.videoShortcut}</a>
                      <a href="/api/shortcut/reelgrab-audio.shortcut?mode=audio" download={`${APP_NAME} Audio.shortcut`} className="rounded-[14px] border border-white/20 bg-white/[0.05] px-2 py-3 text-center text-[11px] font-bold text-white transition hover:bg-white/10">{t.audioShortcut}</a>
                    </div>
                    <p className="mt-3 text-[10px] leading-4 text-white/45">{t.safariInstructions}</p>
                    <p className="mt-2 text-[10px] leading-4 text-white/45">{t.photosPermissionNote}</p>
                  </>
                )}
              </section>
            )}
          </aside>
        </div>

        <footer className="flex flex-col gap-2 border-t border-black/[0.08] pt-4 text-[10px] text-neutral-500 sm:flex-row sm:items-center sm:justify-between dark:border-white/[0.09] dark:text-neutral-500">
          <span>{t.footerPersonal}</span>
          <span className="font-semibold tracking-[0.12em]">{t.footerNoAds}</span>
        </footer>
      </div>
    </main>
  );
}
