import { Link } from '@tanstack/react-router';
import type { TimelineRowView } from '#/lib/server/research-view';
import { cn } from '#/lib/utils';

export function ResearchTimeline({ events }: { events: TimelineRowView[] }) {
  return (
    <ol className="space-y-6 border-l border-border pl-5">
      {events.map((event) => (
        <li key={event.key} className="relative">
          <span
            aria-hidden="true"
            className={cn(
              'absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full border border-card',
              event.tone === 'warning'
                ? 'bg-[var(--color-warning)]'
                : event.tone === 'info'
                  ? 'bg-accent'
                  : 'bg-primary',
            )}
          />
          {event.timestamp ? (
            <time className="block font-mono text-xs text-muted-foreground">{event.timestamp}</time>
          ) : null}
          <p className="font-medium">{event.title}</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {event.text ? `${event.text} ` : ''}
            <Link className="underline underline-offset-4" to={event.linkHref}>
              {event.linkLabel}
            </Link>
          </p>
        </li>
      ))}
    </ol>
  );
}
