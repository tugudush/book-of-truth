import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  APP_DATA_CLEARED_EVENT,
  APP_DATA_UPDATED_EVENT,
  THEME_STORAGE_KEY,
} from '../lib/appData.ts';

export type ThemePref = 'light' | 'dark' | 'system';

const THEME_KEY = THEME_STORAGE_KEY;

function readPref(): ThemePref {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // Ignore storage failures
  }
  return 'system';
}

function applyTheme(pref: ThemePref): void {
  const root = document.documentElement;
  if (pref === 'light' || pref === 'dark') {
    root.setAttribute('data-theme', pref);
  } else {
    root.removeAttribute('data-theme');
  }
}

interface ThemeContextValue {
  pref: ThemePref;
  setPref: (pref: ThemePref) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() =>
    typeof document === 'undefined' ? 'system' : readPref()
  );

  useEffect(() => {
    applyTheme(pref);
  }, [pref]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => {
      if (readPref() === 'system') applyTheme('system');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onDataCleared = (event: Event) => {
      const categories = (event as CustomEvent<readonly string[]>).detail;
      if (!categories || categories.includes('theme')) {
        const next = readPref();
        setPrefState(next);
        applyTheme(next);
      }
    };
    window.addEventListener(APP_DATA_CLEARED_EVENT, onDataCleared);
    window.addEventListener(APP_DATA_UPDATED_EVENT, onDataCleared);
    return () => {
      window.removeEventListener(APP_DATA_CLEARED_EVENT, onDataCleared);
      window.removeEventListener(APP_DATA_UPDATED_EVENT, onDataCleared);
    };
  }, []);

  const setPref = useCallback((next: ThemePref) => {
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage failures
    }
    setPrefState(next);
  }, []);

  const value = useMemo(() => ({ pref, setPref }), [pref, setPref]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}
