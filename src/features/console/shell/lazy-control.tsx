import {
  lazy,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { ThemeToggle } from '#/components/theme-toggle';
import { Button } from '#/components/ui/button';
import {
  agencyCommandDestinations,
  caseTabs,
  creationDestinations,
  paperReferenceNav,
  resolveCaseNavTo,
  sidebarGroups,
} from './nav';

type ControlModule<Props> = { default: (props: Props) => ReactElement };
type Control = 'commands' | 'create' | 'more';
type RecoveryProps = {
  caseId: string;
  variant?: 'agency' | 'case';
  trigger: RefObject<HTMLButtonElement | null>;
  onOpenChange: (open: boolean) => void;
  children?: ReactNode;
};

// Hover, focus, and activation share one download. Catch import failures only.
export function lazyControl<Props extends object>(
  control: Control,
  url: string,
  load: () => Promise<ControlModule<Props>>,
) {
  let pending: Promise<ControlModule<Props & RecoveryProps>> | undefined;
  let failures = 0;
  let Menu = lazy(download);

  function Fallback(props: RecoveryProps) {
    return (
      <QuickLinks
        {...props}
        control={control}
        onOpenChange={(open) => {
          // React.lazy caches a resolved fallback too. Keep it stable while
          // the dialog is open, then give the next activation a fresh attempt.
          Menu = lazy(download);
          props.onOpenChange(open);
        }}
      />
    );
  }

  function request(): Promise<ControlModule<Props>> {
    if (!failures) return load();
    // A browser can remember a failed import by URL for the life of the page.
    const retry = new URL(url, import.meta.url);
    retry.searchParams.set('retry', String(failures));
    return import(/* @vite-ignore */ retry.href);
  }

  function download() {
    pending ??= request().catch((error: unknown) => {
      failures++;
      pending = undefined;
      console.warn('Console control unavailable', control, error);
      return { default: Fallback };
    });
    return pending;
  }

  function preload() {
    // Restoring focus after a failure must not trigger another network request.
    if (!failures) void download();
  }

  function Control(props: Props & RecoveryProps) {
    return <Menu {...props} />;
  }

  return { Control, preload };
}

function linksFor(control: Control, variant: RecoveryProps['variant']) {
  if (control === 'create') return creationDestinations;
  if (control === 'commands') return [...agencyCommandDestinations, ...caseTabs];
  const items =
    variant === 'agency'
      ? agencyCommandDestinations
      : sidebarGroups.flatMap((group) => group.items);
  return [...items, paperReferenceNav];
}

// A browser can cache a failed import across reloads. Keep navigation local to the
// shell and use regular links so a broken chunk never takes down the current page.
function QuickLinks({
  control,
  children,
  trigger,
  caseId,
  variant,
  onOpenChange,
}: RecoveryProps & { control: Control }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const links = linksFor(control, variant).filter((link) =>
    link.label.toLowerCase().includes(query),
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <>
      {children}
      <dialog
        ref={dialog}
        aria-labelledby={title}
        aria-describedby={description}
        onClose={() => {
          onOpenChange(false);
          requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
        }}
        className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-lg bg-popover p-5 text-popover-foreground shadow-lg backdrop:bg-black/40"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id={title} className="text-base font-semibold">
            Quick links
          </h2>
          <Button
            size="sm"
            className="min-h-11"
            variant="secondary"
            onClick={() => dialog.current?.close()}
          >
            Keep working
          </Button>
        </div>
        <p id={description} className="mt-1 text-sm text-muted-foreground">
          The menu didn’t load. You can still open a page directly.
        </p>
        {control === 'more' && (
          <div className="mt-3 flex items-center justify-between text-sm">
            Appearance <ThemeToggle />
          </div>
        )}
        {control !== 'create' && (
          <input
            type="search"
            aria-label="Filter destinations"
            placeholder="Filter destinations"
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value)}
            className="mt-3 min-h-11 w-full rounded-md border border-border bg-background px-3 text-base"
          />
        )}
        <nav className="mt-3" aria-label="Destinations">
          {links.map(({ label, to }) => (
            <a
              key={label}
              className="console-destination min-h-11"
              href={resolveCaseNavTo(to, caseId)}
              tabIndex={0}
            >
              {label}
            </a>
          ))}
          {!links.length && (
            <output className="text-sm text-muted-foreground">No matching pages.</output>
          )}
        </nav>
      </dialog>
    </>
  );
}
