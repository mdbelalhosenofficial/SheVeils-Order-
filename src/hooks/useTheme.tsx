import React, { createContext, useContext, useEffect, useState } from 'react';
import { syncNativeStatusBar } from '@/lib/native';

export type ThemeMode = 'light' | 'dark';

export type ThemeId =
  | 'google'
  | 'google-dark'
  | 'crystal-glass'
  | 'crystal-dark'
  | 'rose'
  | 'emerald'
  | 'plum'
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
    id: 'crystal-glass',
    mode: 'light',
    nameBn: 'ক্রিস্টাল গ্লাস',
    nameEn: 'Crystal Glass',
    primary: '#0f62fe',
    accent: '#7c3aed',
    bgMeta: '#eef4fc',
  },
  {
    id: 'crystal-dark',
    mode: 'dark',
    nameBn: 'ক্রিস্টাল নাইট',
    nameEn: 'Crystal Night',
    primary: '#7dd3fc',
    accent: '#c4b5fd',
    bgMeta: '#0c1220',
  },
  {
    id: 'google',
    mode: 'light',
    nameBn: 'গুগল ক্লাসিক',
    nameEn: 'Google Light',
    primary: '#1a73e8',
    accent: '#185abc',
    bgMeta: '#f8f9fa',
  },
  {
    id: 'google-dark',
    mode: 'dark',
    nameBn: 'গুগল ডার্ক',
    nameEn: 'Google Dark',
    primary: '#8ab4f8',
    accent: '#669df6',
    bgMeta: '#202124',
  },
  {
    id: 'rose',
    mode: 'light',
    nameBn: 'রোজ সফট',
    nameEn: 'Soft Rose',
    primary: '#c5221f',
    accent: '#d93025',
    bgMeta: '#fef7f6',
  },
  {
    id: 'emerald',
    mode: 'light',
    nameBn: 'গুগল গ্রিন',
    nameEn: 'Google Green',
    primary: '#1e8e3e',
    accent: '#137333',
    bgMeta: '#f6fbf7',
  },
  {
    id: 'plum',
    mode: 'light',
    nameBn: 'রয়্যাল পার্পল',
    nameEn: 'Material Indigo',
    primary: '#6200ee',
    accent: '#3700b3',
    bgMeta: '#f7f5fc',
  },
  {
    id: 'noir-gold',
    mode: 'dark',
    nameBn: 'ডার্ক গোল্ড',
    nameEn: 'Dark Amber',
    primary: '#fbbc04',
    accent: '#f29900',
    bgMeta: '#1e1d1a',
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
const LEGACY_V3_KEY = 'sheveils_theme_id_v3';
const THEME_ID_KEY = 'sheveils_theme_id_v4';
const LAST_LIGHT_KEY = 'sheveils_last_light_theme_v4';
const LAST_DARK_KEY = 'sheveils_last_dark_theme_v4';

function findThemeOption(id: string | null | undefined): AppThemeOption | undefined {
  return APP_THEMES.find((t) => t.id === id);
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeId, setThemeIdState] = useState<ThemeId>(() => {
    try {
      const savedV4 = localStorage.getItem(THEME_ID_KEY);
      if (findThemeOption(savedV4)) return savedV4 as ThemeId;

      const savedV3 = localStorage.getItem(LEGACY_V3_KEY);
      if (savedV3 && findThemeOption(savedV3)) {
        if (savedV3 === 'google') return 'crystal-glass';
        if (savedV3 === 'google-dark') return 'crystal-dark';
        return savedV3 as ThemeId;
      }

      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      return legacy === 'dark' ? 'crystal-dark' : 'crystal-glass';
    } catch {
      return 'crystal-glass';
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
        setThemeIdState(found && found.mode === 'dark' ? found.id : 'crystal-dark');
      } else {
        const lastLight = localStorage.getItem(LAST_LIGHT_KEY);
        const found = findThemeOption(lastLight);
        setThemeIdState(found && found.mode === 'light' ? found.id : 'crystal-glass');
      }
    } catch {
      setThemeIdState(mode === 'dark' ? 'crystal-dark' : 'crystal-glass');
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
