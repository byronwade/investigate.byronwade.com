import { listTimeline } from '#/features/console/data/getters';
import { ConsolePage } from '#/features/console/ui/console-page';
import { EmptyState } from '#/features/console/ui/empty-state';
import { PageHeader } from '#/features/console/ui/page-header';

export function TimelinePage({ caseId }: { caseId: string }) {
  const events = listTimeline(caseId);
  return (
    <ConsolePage>
      <PageHeader title="Timeline" meta={`${events.length} events`} />
      {events.length === 0 ? (
        <EmptyState
          title="No events recorded"
          description="Case activity will appear here in order."
        />
      ) : (
        <ol className="max-w-4xl">
          {events.map((event) => (
            <li
              key={event.id}
              className="group relative ml-1 grid gap-1 pb-7 pl-6 last:pb-0 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-5"
            >
              <span
                aria-hidden="true"
                className="absolute top-2 left-0 h-full w-px bg-border group-last:hidden"
              />
              <span
                aria-hidden="true"
                className="absolute top-1.5 -left-[3.5px] size-2 rounded-full bg-muted-foreground ring-4 ring-background"
              />
              <div className="console-meta pt-0.5">{event.atLabel}</div>
              <div className="space-y-1">
                <p className="text-sm font-medium leading-relaxed">{event.summary}</p>
                <span className="text-xs text-muted-foreground first-letter:uppercase">
                  {event.kind}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </ConsolePage>
  );
}
