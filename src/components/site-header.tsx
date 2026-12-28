import { Link } from '@tanstack/react-router';
import { ThemeToggle } from '#/components/theme-toggle';
import { getPublicEnv } from '#/lib/shared/env';

const navItems = [
  { to: '/', label: 'Home' },
  { to: '/foundation', label: 'Foundation' },
  { to: '/console', label: 'Console' },
  { to: '/research', label: 'Research' },
] as const;

export function SiteHeader() {
  const { VITE_APP_NAME } = getPublicEnv();
  return (
    <header className="site-header">
      <div className="container-content">
        <Link tabIndex={0} to="/" className="site-brand" aria-label={VITE_APP_NAME}>
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>{VITE_APP_NAME}</span>
        </Link>
        <nav aria-label="Primary">
          {navItems.map(({ to, label }) => (
            <Link
              tabIndex={0}
              key={to}
              to={to}
              activeOptions={{ exact: to === '/' }}
              activeProps={{ 'aria-current': 'page' }}
            >
              {label}
            </Link>
          ))}
        </nav>
        <ThemeToggle />
      </div>
    </header>
  );
}
