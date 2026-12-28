import type { ReactNode } from 'react';
import { cn } from '#/lib/utils';

export function PageHeader({
  title,
  description,
  meta,
  actions,
  className,
  hideTitleOnMobile = false,
}: {
  title: string;
  description?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** The sticky bar can carry the short title, but keep a heading for assistive technology. */
  hideTitleOnMobile?: boolean;
}) {
  return (
    <header
      className={cn(
        'flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between',
        hideTitleOnMobile && !meta && !actions && 'max-lg:sr-only',
        className,
      )}
    >
      <div
        className={cn(
          'min-w-0 space-y-1.5 sm:flex-1',
          hideTitleOnMobile && !meta && 'max-lg:sr-only',
        )}
      >
        <h1 className={cn('console-heading', hideTitleOnMobile && 'max-lg:sr-only')}>{title}</h1>
        {description ? (
          <p
            className={cn(
              'max-w-[68ch] text-sm text-muted-foreground',
              hideTitleOnMobile && 'max-lg:sr-only',
            )}
          >
            {description}
          </p>
        ) : null}
        {meta ? <div className="text-[13px] text-muted-foreground">{meta}</div> : null}
      </div>
      {actions ? <div className="console-actions">{actions}</div> : null}
    </header>
  );
}
