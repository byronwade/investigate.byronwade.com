import { Link } from '@tanstack/react-router';
import type * as React from 'react';

type ConsoleLinkProps = {
  to: string;
  ref?: React.Ref<HTMLAnchorElement>;
  className?: string;
  children: React.ReactNode;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  activeProps?: {
    className?: string;
    'aria-current'?: 'page';
  };
  activeOptions?: {
    exact?: boolean;
    includeHash?: boolean;
    includeSearch?: boolean;
  };
  'aria-current'?: 'page';
};

/**
 * WebKit needs an explicit tab stop when keyboard navigation skips native links.
 * A slotted menu item may override tabIndex through rest. Paths are absolute under `/console`.
 */
export function ConsoleLink({
  to,
  className,
  children,
  onClick,
  activeProps,
  activeOptions,
  ...rest
}: ConsoleLinkProps): React.JSX.Element {
  return (
    <Link
      tabIndex={0}
      to={to}
      className={className}
      {...(onClick ? { onClick } : {})}
      {...(activeProps ? { activeProps } : {})}
      {...(activeOptions ? { activeOptions } : {})}
      {...rest}
    >
      {children}
    </Link>
  );
}
