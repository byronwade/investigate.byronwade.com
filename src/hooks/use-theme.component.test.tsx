import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '#/components/theme-toggle';
import { applyTheme, THEME_STORAGE_KEY } from '#/lib/client/theme';
import { useTheme } from './use-theme';

function ThemeProbe() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button type="button" onClick={toggleTheme}>
      {theme}
    </button>
  );
}

describe('useTheme', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    applyTheme('light');
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('synchronizes desktop and mobile toggles across tabs and storage clears', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ThemeToggle />
        <ThemeToggle />
      </>,
    );
    const [desktop] = screen.getAllByRole('button', { name: 'Switch to dark theme' });
    if (!desktop) throw new Error('Missing desktop control');
    await user.click(desktop);
    expect(screen.getAllByRole('button', { name: 'Switch to light theme' })).toHaveLength(2);
    expect(document.documentElement.dataset.theme).toBe('dark');
    act(() => {
      window.localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(screen.getAllByRole('button', { name: 'Switch to dark theme' })).toHaveLength(2);
    act(() => {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY }));
    });
    expect(screen.getAllByRole('button', { name: 'Switch to light theme' })).toHaveLength(2);
  });

  it('keeps an explicit preference while storage is blocked', async () => {
    const user = userEvent.setup();
    const deny = () => {
      throw new DOMException('Unavailable', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(deny);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(deny);
    const first = render(<ThemeToggle />);
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    first.unmount();
    render(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
  });

  it('toggles theme on interaction', async () => {
    const user = userEvent.setup();
    render(<ThemeProbe />);
    const button = await screen.findByRole('button');
    const initial = button.textContent;
    await user.click(button);
    expect(button.textContent).not.toBe(initial);
  });
});
