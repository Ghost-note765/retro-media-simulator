import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'platinum' | 'warm_studio' | 'midnight';

export interface ThemeMeta {
  id: ThemeMode;
  label: string;
  shortLabel: string;
  guideRef: string;
  swatchBg: string;
  swatchAccent: string;
  metaThemeColor: string;
}

export const THEME_METAS: ThemeMeta[] = [
  {
    id: 'platinum',
    label: '白金模式',
    shortLabel: '白金',
    guideRef: 'Mac OS 8 Platinum (1997) · Lucida / Monaco',
    swatchBg: '#e4e4e4',
    swatchAccent: '#2c52b8',
    metaThemeColor: '#dddddd',
  },
  {
    id: 'warm_studio',
    label: '暖米模式',
    shortLabel: '暖米',
    guideRef: 'SGI Indigo Magic (1996) · Optima / 宋体',
    swatchBg: '#e8dfce',
    swatchAccent: '#c25516',
    metaThemeColor: '#e5dccb',
  },
  {
    id: 'midnight',
    label: '深夜模式',
    shortLabel: '深夜',
    guideRef: 'Sony BVM / Mac Pro (2009) · 拉丝黑铝 / DIN',
    swatchBg: '#1b1d21',
    swatchAccent: '#86ccf5',
    metaThemeColor: '#1b1d21',
  },
];

const THEME_STORAGE_KEY = 'retro_media_sim_theme_v1';

function loadSavedTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'platinum' || raw === 'warm_studio' || raw === 'midnight') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'midnight';
}

export function useThemeMode() {
  const [theme, setThemeState] = useState<ThemeMode>(() => loadSavedTheme());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = THEME_METAS.find((t) => t.id === theme);
    if (meta) {
      const tag = document.querySelector('meta[name="theme-color"]');
      if (tag) tag.setAttribute('content', meta.metaThemeColor);
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ['platinum', 'warm_studio', 'midnight'];
    setThemeState((curr) => {
      const next = order[(order.indexOf(curr) + 1) % order.length];
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const currentMeta = THEME_METAS.find((t) => t.id === theme) ?? THEME_METAS[2];

  return { theme, setTheme, cycleTheme, currentMeta };
}
