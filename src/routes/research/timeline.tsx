import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { Heading, researchHead } from '#/features/research/components/research-common';
import { ResearchTimeline } from '#/features/research/components/research-timeline';

const getTimeline = createServerFn({ method: 'GET' }).handler(async () => {
  const { getResearchTimelineData } = await import('#/lib/server/research-view');
  return getResearchTimelineData();
});

function ResearchTimelinePage() {
  const { days } = Route.useLoaderData();
  return (
    <>
      <Heading title="Research timeline">
        Follow the public record from question to decision. Entries with times use UTC. Day-only
        records appear separately.
      </Heading>
      {days.map((group) => (
        <section
          key={group.day}
          className="grid gap-6 border-t border-border py-9 md:grid-cols-[14rem_1fr]"
        >
          <h2 className="font-display text-xl font-semibold tracking-tight">{group.dateLabel}</h2>
          <div className="max-w-2xl">
            <ResearchTimeline events={group.timed} />
            {group.untimed.length > 0 ? (
              <>
                <h3 className="mb-5 mt-8 border-t border-border pt-6 text-sm font-medium">
                  Recorded on this date, time unavailable
                </h3>
                <ResearchTimeline events={group.untimed} />
              </>
            ) : null}
          </div>
        </section>
      ))}
    </>
  );
}

export const Route = createFileRoute('/research/timeline')({
  loader: () => getTimeline(),
  head: () =>
    researchHead(
      '/timeline',
      'Timeline',
      'Follow Investigate research questions, reviews, releases, and correction notices.',
    ),
  component: ResearchTimelinePage,
});
