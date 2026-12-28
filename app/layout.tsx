import type { Metadata, Viewport } from 'next';
import './globals.css';
import { APP_NAME } from '@/lib/app-config';

const SEO_TITLE = `${APP_NAME} — Video Downloader for TikTok, Instagram & More`;
const SEO_DESCRIPTION =
  'Download public videos from TikTok, Instagram, YouTube and Facebook as MP4, or extract MP3 audio. Free, no account needed, with English and Kurdish Sorani support.';

export const metadata: Metadata = {
  title: SEO_TITLE,
  description: SEO_DESCRIPTION,
  applicationName: APP_NAME,
  keywords: [
    'free video downloader',
    'TikTok video downloader',
    'Instagram video downloader',
    'YouTube video downloader',
    'Facebook video downloader',
    'MP4 video downloader',
    'MP3 audio downloader',
    'download video as MP4',
    'extract audio as MP3',
    'Kurdish Sorani video downloader',
  ],
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
    siteName: APP_NAME,
    locale: 'en_US',
    alternateLocale: ['ckb_IQ'],
  },
  twitter: {
    card: 'summary',
    title: SEO_TITLE,
    description: SEO_DESCRIPTION,
  },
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
