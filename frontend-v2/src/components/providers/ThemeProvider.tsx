'use client';

import React, { useEffect } from 'react';
import { useUIPreferencesStore, THEME_COLOR_PALETTES } from '@/lib/stores/useUIPreferencesStore';

/** Browser-local appearance preferences. Account preference persistence is not claimed. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { themeColor, themeMode, fontFamily, fontSize, initFromStorage } = useUIPreferencesStore();
  useEffect(() => { initFromStorage(); }, [initFromStorage]);
  useEffect(() => {
    const root = document.documentElement;
    const palette = THEME_COLOR_PALETTES[themeColor] ?? THEME_COLOR_PALETTES.indigo;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = themeMode === 'dark' || (themeMode === 'auto' && media.matches);
      const fontFamilies = {
        Inter: 'var(--font-inter), ui-sans-serif, system-ui, sans-serif',
        Poppins: 'var(--font-poppins), ui-sans-serif, system-ui, sans-serif',
        Roboto: 'var(--font-roboto), ui-sans-serif, system-ui, sans-serif',
        'DM Sans': 'var(--font-dm-sans), ui-sans-serif, system-ui, sans-serif',
        Montserrat: 'var(--font-montserrat), ui-sans-serif, system-ui, sans-serif',
      } as const;
      root.classList.toggle('dark', dark);
      document.body.classList.toggle('dark', dark);
      root.style.colorScheme = dark ? 'dark' : 'light';
      const tokens: Record<string, string> = {
        '--primary': palette.color,
        '--primary-foreground': '#ffffff',
        '--primary-soft': dark ? palette.darkSoftBg : palette.softBg,
        '--primary-border': dark ? palette.darkBorder : palette.border,
        '--primary-glow': palette.glow,
        '--owner-accent': palette.color,
        '--owner-accent-soft': dark ? palette.darkSoftBg : palette.softBg,
        '--owner-accent-border': dark ? palette.darkBorder : palette.border,
        '--owner-canvas': dark ? '#101015' : '#f5f6fc',
        '--owner-canvas-start': dark ? '#111117' : '#f9faff',
        '--owner-canvas-end': dark ? '#101015' : '#f8f9fe',
        '--owner-accent-wash': dark ? palette.darkSoftBg : palette.glow.replace('0.4', '0.035'),
        '--owner-surface': dark ? '#19191f' : '#ffffff',
        '--owner-surface-subtle': dark ? '#202028' : '#fafaff',
        '--owner-border': dark ? '#30303b' : '#e8e9f2',
        '--owner-text': dark ? '#f5f5fa' : '#11142a',
        '--owner-muted': dark ? '#a5a5b8' : '#68718c',
        '--font-current': fontFamilies[fontFamily] ?? fontFamilies.Inter,
      };
      Object.entries(tokens).forEach(([name, value]) => root.style.setProperty(name, value));
      root.style.fontSize = fontSize === 'sm' ? '15px' : fontSize === 'lg' ? '17px' : '16px';
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [themeColor, themeMode, fontFamily, fontSize]);
  return <>{children}</>;
}
