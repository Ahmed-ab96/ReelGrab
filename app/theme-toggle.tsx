'use client';

import { useEffect, useState } from 'react';
import { translations, type Language } from './translations';

type Theme = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'reelgrab-theme';

// Cycle order: Auto (follow the phone) → Light → Dark → back to Auto.
const NEXT: Record<Theme, Theme> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

const VIEW: Record<Theme, { glyph: string; label: string }> = {
  system: { glyph: '◐', label: 'Auto' },
  light: { glyph: '☀', label: 'Light' },
  dark: { glyph: '☾', label: 'Dark' },
};

/**
 * One-tap appearance button. Each tap cycles Auto → Light → Dark. "Auto" (the
 * default) follows the phone's light/dark setting; Light and Dark pin it
 * until changed. The choice is kept in localStorage and re-applied before
 * paint by the script in layout.tsx.
 */
export default function ThemeToggle({ language }: { language: Language }) {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    setTheme(stored === 'light' || stored === 'dark' ? stored : 'system');
  }, []);

  useEffect(() => {
    if (!theme) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Private browsing — the choice just won't persist.
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.classList.toggle(
        'dark',
        theme === 'dark' || (theme === 'system' && media.matches)
      );
    };
    apply();
    if (theme !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  const current = theme ?? 'system';
  const view = VIEW[current];
  const t = translations[language];
  const themeLabel =
    language === 'ckb'
      ? current === 'system'
        ? t.appearanceAuto
        : current === 'light'
          ? t.appearanceLight
          : t.appearanceDark
      : view.label;

  return (
    <button
      type="button"
      onClick={() => setTheme(NEXT[current])}
      aria-label={`${t.appearance}: ${themeLabel} — ${language === 'ckb' ? 'بۆ گۆڕین لێی بدە' : 'tap to change'}`}
      title={`${t.appearance}: ${themeLabel}`}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white text-neutral-700 shadow-sm transition hover:bg-neutral-50 active:scale-95 dark:border-white/10 dark:bg-[#20211e] dark:text-neutral-200 dark:hover:bg-[#292a26]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-[18px] w-[18px]"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {current === 'system' ? (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" stroke="none" />
          </>
        ) : current === 'light' ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
          </>
        ) : (
          <path d="M20.2 15.5A8.5 8.5 0 0 1 8.5 3.8 8.6 8.6 0 1 0 20.2 15.5Z" />
        )}
      </svg>
    </button>
  );
}
