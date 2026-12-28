import { useSyncExternalStore } from 'react';
import {
  applyTheme,
  getPreferredTheme,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  type Theme,
  toggleTheme,
} from '#/lib/client/theme';

function subscribe(onChange: () => void) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  function sync() {
    document.documentElement.dataset.theme = getPreferredTheme();
    onChange();
  }
  function onStorage(event: StorageEvent) {
    if (!event.key || event.key === THEME_STORAGE_KEY) sync();
  }
  document.documentElement.dataset.theme = getPreferredTheme();
  media.addEventListener('change', sync);
  window.addEventListener('storage', onStorage);
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => {
    media.removeEventListener('change', sync);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  };
}

const getServerTheme = (): Theme => 'light';

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getPreferredTheme, getServerTheme);
  return {
    theme,
    setTheme: applyTheme,
    toggleTheme: () => applyTheme(toggleTheme(getPreferredTheme())),
  };
}
