import type * as React from 'react';
import { vi } from 'vitest';

// Stub just navigation for isolated console renders and keep TanStack's hydration behavior.
export async function routerStub(pathname = '/') {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router');
  return {
    ...actual,
    Link: ({
      children,
      to,
      className,
      activeProps,
      activeOptions,
      onClick,
      ...rest
    }: {
      children: React.ReactNode;
      to: string;
      className?: string;
      onClick?: React.MouseEventHandler<HTMLAnchorElement>;
      activeProps?: { className?: string; 'aria-current'?: 'page' };
      activeOptions?: { exact?: boolean };
    }) => {
      const isActive = activeOptions?.exact
        ? pathname === to
        : pathname === to || pathname.startsWith(`${to}/`);
      const mergedClassName = [className, isActive ? activeProps?.className : undefined]
        .filter(Boolean)
        .join(' ');
      return (
        <a
          href={to}
          className={mergedClassName}
          aria-current={isActive ? (activeProps?.['aria-current'] ?? 'page') : undefined}
          onClick={onClick}
          {...rest}
        >
          {children}
        </a>
      );
    },
    useNavigate: () => vi.fn(),
    useRouterState: (opts?: {
      select?: (state: { location: { pathname: string } }) => unknown;
    }) => {
      const state = { location: { pathname } };
      return opts?.select ? opts.select(state) : state;
    },
  };
}
