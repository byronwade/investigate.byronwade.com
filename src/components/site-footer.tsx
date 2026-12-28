import { getPublicEnv } from '#/lib/shared/env';

export function SiteFooter() {
  const { VITE_APP_NAME } = getPublicEnv();
  return (
    <footer className="bg-[var(--canvas)] py-8 text-[13px] text-muted-foreground">
      <div className="container-content flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <img src="/favicon.svg" width={20} height={20} alt="" />
          {VITE_APP_NAME}
        </p>
        <p>
          Built with TanStack Start and Vite. See{' '}
          <code className="text-xs text-foreground">DESIGN.md</code> for interface guidelines.
        </p>
      </div>
    </footer>
  );
}
