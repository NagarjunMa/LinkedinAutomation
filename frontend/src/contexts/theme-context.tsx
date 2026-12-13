"use client";

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';

export type Theme = 'light' | 'dark';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  isDark: boolean;
  isLight: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: ReactNode;
}

/** Stored choice wins; otherwise follow the operating-system colour scheme. */
export function resolveInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem('prism-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Storage can be blocked; fall through to the system preference.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>('dark');

  useEffect(() => {
    // The blocking script in <head> already set the class before first paint; mirror it into state.
    const initial = resolveInitialTheme();
    setThemeState(initial);
    applyTheme(initial);
  }, []);

  const applyTheme = (newTheme: Theme) => {
    if (typeof document !== 'undefined') {
      // Remove all existing theme classes
      document.body.classList.remove('landing-light', 'landing-dark');
      document.documentElement.classList.remove('light', 'dark');

      // Add new theme classes
      document.body.classList.add(`landing-${newTheme}`);
      document.documentElement.classList.add(newTheme);

      // Update data attribute for shadcn components
      document.documentElement.setAttribute('data-theme', newTheme);

      // Clear manual style overrides to let CSS classes take over
      const root = document.documentElement;
      root.style.removeProperty('--app-bg');
      root.style.removeProperty('--app-text');
      root.style.removeProperty('--app-card');
      root.style.removeProperty('--app-card-border');
      root.style.removeProperty('--app-muted');
      root.style.removeProperty('--app-accent');
    }
  };

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
    applyTheme(newTheme);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('prism-theme', newTheme);
      } catch {
        // Ignore blocked storage.
      }
    }
  };

  const toggleTheme = () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
  };

  const value: ThemeContextType = {
    theme,
    toggleTheme,
    setTheme,
    isDark: theme === 'dark',
    isLight: theme === 'light',
  };

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextType {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
