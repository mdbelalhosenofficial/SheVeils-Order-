import React, { createContext, useContext, useEffect, useState } from 'react';
import { syncNativeStatusBar } from '@/lib/native';

export type ThemeMode = 'light' | 'dark';
export type ThemeId = ThemeMode;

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
    id: 'light',
    mode: 'light',
    nameBn: 'লাইট',
    nameEn: 'Light',
    primary: '#1a73e8',
    accent: '#1557b0',
    bgMeta: '#f3f5f8',
  },
  {
    id: 'dark',
    mode: 'dark',
    nameBn: 'ডার্ক',
    nameEn: 'Dark',
    primary: '#60a5fa',
    accent: '#3b82f6',
    bgMeta: '#111317',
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
const STORAGE_KEY = 'sheveils_theme_mode';
const LEGACY_V3_KEY = 'sheveils_theme_id_v3';
const LEGACY_V4_KEY = 'sheveils_theme_id_v4';

function mapStoredToMode(raw: string | null | undefined): ThemeMode | null {
  if (!raw) return null;
  if (raw === 'dark' || raw === 'crystal-dark' || raw === 'google-dark' || raw === 'noir-gold') {
    return 'dark';
  }
  if (
    raw === 'light' ||
    raw === 'crystal-glass' ||
    raw === 'google' ||
    raw === 'rose' ||
    raw === 'emerald' ||
    raw === 'plum'
  ) {
    return 'light';
  }
  return null;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      return (
        mapStoredToMode(localStorage.getItem(STORAGE_KEY)) ||
        mapStoredToMode(localStorage.getItem(LEGACY_V4_KEY)) ||
        mapStoredToMode(localStorage.getItem(LEGACY_V3_KEY)) ||
        'light'
      );
    } catch {
      return 'light';
    }
  });

  const activeOpt = theme === 'dark' ? APP_THEMES[1] : APP_THEMES[0];

  useEffect(() => {
    const isDark = theme === 'dark';
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.setAttribute('data-theme', theme);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', activeOpt.bgMeta);
    }
    syncNativeStatusBar(isDark);

    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [activeOpt.bgMeta, theme]);

  const setTheme = (mode: ThemeMode) => {
    setThemeState(mode === 'dark' ? 'dark' : 'light');
  };

  const setThemeId = (id: ThemeId) => {
    setThemeState(id === 'dark' ? 'dark' : 'light');
  };

  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, themeId: theme, setTheme, setThemeId, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
