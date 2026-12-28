export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'investigate-theme';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

// Fallback for a private window that blocks local storage.
let temporaryTheme: Theme | undefined;
export const THEME_CHANGE_EVENT = 'investigate-theme-change';

function readStoredTheme(): Theme | undefined {
  if (typeof window === 'undefined' || temporaryTheme) return temporaryTheme;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

export function getPreferredTheme(): Theme {
  if (typeof window === 'undefined') return 'light';

  const stored = readStoredTheme();
  if (stored) return stored;

  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    temporaryTheme = undefined;
  } catch {
    temporaryTheme = theme;
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

export function toggleTheme(current: Theme): Theme {
  return current === 'light' ? 'dark' : 'light';
}
