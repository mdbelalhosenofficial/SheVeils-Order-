import React, { createContext, useContext, useEffect, useState } from 'react';
import { syncNativeStatusBar } from '@/lib/native';

export type ThemeMode = 'light' | 'dark';

export type ThemeId =
  | 'ocean'
  | 'rose'
  | 'emerald'
  | 'plum'
  | 'midnight'
  | 'noir-gold';

export interface AppThemeOption {
  id: ThemeId;
  mode: ThemeMode;
  nameBn: string;
  nameEn: string;
  primary: string;
  accent: string;
  bgMeta: string;
}

export const APP_THEMES: AppThemeOption[] = [
  {
    id: 'ocean',
    mode: 'light',
    nameBn: 'অ্যাকোয়া ব্লু',
    nameEn: 'Ocean Blue',
    primary: '#0a66ff',
    accent: '#5b46f6',
    bgMeta: '#eef3ff',
  },
  {
    id: 'rose',
    mode: 'light',
    nameBn: 'রোজ ভেলভেট',
    nameEn: 'Rose Velvet',
    primary: '#be185d',
    accent: '#db2777',
    bgMeta: '#fdf2f8',
  },
  {
    id: 'emerald',
    mode: 'light',
    nameBn: 'এমেরাল্ড সেজ',
    nameEn: 'Emerald Sage',
    primary: '#059669',
    accent: '#0d9488',
    bgMeta: '#ecfdf5',
  },
  {
    id: 'plum',
    mode: 'light',
    nameBn: 'রয়্যাল প্লাম',
    nameEn: 'Royal Plum',
    primary: '#7c3aed',
    accent: '#9333ea',
    bgMeta: '#f5f3ff',
  },
  {
    id: 'midnight',
    mode: 'dark',
    nameBn: 'মিডনাইট ডার্ক',
    nameEn: 'Midnight Dark',
    primary: '#60a5fa',
    accent: '#818cf8',
    bgMeta: '#090d1a',
  },
  {
    id: 'noir-gold',
    mode: 'dark',
    nameBn: 'নয়ার গোল্ড',
    nameEn: 'Noir Gold',
    primary: '#f59e0b',
    accent: '#d97706',
    bgMeta: '#0c0b09',
  },
];

interface ThemeContextValue {
  theme: ThemeMode;
  themeId: ThemeId;
  setTheme: (mode: ThemeMode) => void;
  setThemeId: (id: ThemeId) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const LEGACY_STORAGE_KEY = 'sheveils_theme_mode';
const THEME_ID_KEY = 'sheveils_theme_id_v2';
const LAST_LIGHT_KEY = 'sheveils_last_light_theme';
const LAST_DARK_KEY = 'sheveils_last_dark_theme';

function findThemeOption(id: string | null | undefined): AppThemeOption | undefined {
  return APP_THEMES.find((t) => t.id === id);
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeId, setThemeIdState] = useState<ThemeId>(() => {
    try {
      const savedId = localStorage.getItem(THEME_ID_KEY);
      if (findThemeOption(savedId)) return savedId as ThemeId;
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      return legacy === 'dark' ? 'midnight' : 'ocean';
    } catch {
      return 'ocean';
    }
  });

  const activeOpt = findThemeOption(themeId) || APP_THEMES[0];
  const theme: ThemeMode = activeOpt.mode;

  useEffect(() => {
    const isDark = activeOpt.mode === 'dark';
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.setAttribute('data-theme', activeOpt.id);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', activeOpt.bgMeta);
    }
    syncNativeStatusBar(isDark);

    try {
      localStorage.setItem(THEME_ID_KEY, activeOpt.id);
      localStorage.setItem(LEGACY_STORAGE_KEY, activeOpt.mode);
      if (isDark) {
        localStorage.setItem(LAST_DARK_KEY, activeOpt.id);
      } else {
        localStorage.setItem(LAST_LIGHT_KEY, activeOpt.id);
      }
    } catch {
      // ignore storage errors
    }
  }, [activeOpt]);

  const setThemeId = (id: ThemeId) => {
    if (findThemeOption(id)) {
      setThemeIdState(id);
    }
  };

  const setTheme = (mode: ThemeMode) => {
    try {
      if (mode === 'dark') {
        const lastDark = localStorage.getItem(LAST_DARK_KEY);
        const found = findThemeOption(lastDark);
        setThemeIdState(found && found.mode === 'dark' ? found.id : 'midnight');
      } else {
        const lastLight = localStorage.getItem(LAST_LIGHT_KEY);
        const found = findThemeOption(lastLight);
        setThemeIdState(found && found.mode === 'light' ? found.id : 'ocean');
      }
    } catch {
      setThemeIdState(mode === 'dark' ? 'midnight' : 'ocean');
    }
  };

  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');

  return (
    <ThemeContext.Provider value={{ theme, themeId, setTheme, setThemeId, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
