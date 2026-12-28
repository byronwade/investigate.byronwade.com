import { ArrowClockwise } from '@phosphor-icons/react/dist/csr/ArrowClockwise';
import { useQuery } from '@tanstack/react-query';
import { ActionButton } from '#/components/ui/action-button';
import type { SystemStatus } from '#/lib/server/system-status';

type StatusPanelProps = {
  initialStatus: SystemStatus;
  fetchStatus: () => Promise<SystemStatus>;
};

export function StatusPanel({ initialStatus, fetchStatus }: StatusPanelProps) {
  const query = useQuery({
    queryKey: ['system-status'],
    queryFn: fetchStatus,
    initialData: initialStatus,
    initialDataUpdatedAt: Date.parse(initialStatus.timestamp),
    staleTime: 15_000,
  });
  const { app, environment, nodeVersion, timestamp } = query.data;
  return (
    <section className="rounded-lg bg-secondary p-5 sm:p-7" aria-labelledby="status-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="status-heading">Server status</h2>
        <ActionButton
          type="button"
          data-slot="button"
          className="inline-flex h-11 items-center gap-2 rounded-md px-4 text-sm font-medium hover:bg-accent disabled:cursor-wait disabled:opacity-70"
          disabled={query.isFetching}
          aria-busy={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <ArrowClockwise aria-hidden="true" size={16} />
          Refresh
        </ActionButton>
      </div>
      <dl className="mt-5 space-y-5 text-sm">
        <div className="flex flex-wrap justify-between gap-1">
          <dt className="text-muted-foreground">App</dt>
          <dd className="font-medium">{app}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-1">
          <dt className="text-muted-foreground">Environment</dt>
          <dd>{environment}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-1">
          <dt className="text-muted-foreground">Node</dt>
          <dd className="font-mono">{nodeVersion}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-1">
          <dt className="text-muted-foreground">Checked at</dt>
          <dd className="font-mono text-[13px]">
            <time dateTime={timestamp}>{timestamp.slice(0, 19).replace('T', ' ')} UTC</time>
          </dd>
        </div>
      </dl>
      <div className="mt-5 min-h-5 text-sm">
        {query.isRefetchError && !query.isFetching ? (
          <p className="text-[var(--color-danger)]" role="alert">
            Refresh failed. Showing the last result. Try Refresh again.
          </p>
        ) : (
          <output className="flex items-center gap-2" aria-live="polite">
            <span
              aria-hidden="true"
              className={
                query.isFetching
                  ? 'size-2 rounded-full bg-[var(--pointer)]'
                  : 'size-2 rounded-full bg-[var(--color-success)]'
              }
            />
            {query.isFetching ? 'Refreshing status…' : 'Server responded'}
          </output>
        )}
      </div>
    </section>
  );
}
