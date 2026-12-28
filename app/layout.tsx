import type { Metadata, Viewport } from 'next';
import './globals.css';
import { APP_NAME } from '@/lib/app-config';

export const metadata: Metadata = {
  title: `${APP_NAME} — Video & Audio Downloader`,
  description:
    'Paste a TikTok, Instagram Reels or YouTube Shorts link, preview it, and download it as MP4 or extract the audio as MP3.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f4f0' },
    { media: '(prefers-color-scheme: dark)', color: '#111210' },
  ],
};

// Applied before first paint so a saved Light/Dark choice never flashes the
// system theme first. Mirrors the logic in ThemeToggle.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('reelgrab-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);var l=localStorage.getItem('reelgrab-language');document.documentElement.lang=l==='ckb'?'ckb':'en';document.documentElement.dir=l==='ckb'?'rtl':'ltr';}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-neutral-50 text-neutral-900 antialiased dark:bg-neutral-950 dark:text-neutral-100">
        {children}
      </body>
    </html>
  );
}
