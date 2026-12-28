import { createFileRoute, Link } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { Heading, researchHead } from '#/features/research/components/research-common';

const getRoadmap = createServerFn({ method: 'GET' }).handler(async () => {
  const { getResearchRoadmapData } = await import('#/lib/server/research-view');
  return getResearchRoadmapData();
});

function ResearchRoadmap() {
  const { items } = Route.useLoaderData();
  return (
    <>
      <Heading title="Scientific roadmap">
        Five standing priorities guide Investigate research. Each next step describes evidence still
        needed and carries no release commitment.
      </Heading>
      {items.map((priority) => (
        <section
          id={`priority-${priority.index}`}
          key={priority.title}
          className="grid scroll-mt-20 gap-6 border-t border-border py-10 lg:grid-cols-[1fr_1.65fr] lg:gap-16"
        >
          <div>
            <span className="font-mono text-sm text-muted-foreground">
              Priority 0{priority.index}
            </span>
            <h2 className="font-display mt-3 max-w-sm text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
              {priority.title}
            </h2>
            <p className="mt-4 text-sm text-muted-foreground">
              {priority.activeCount} active investigations in the public record
            </p>
          </div>
          <div>
            <dl className="space-y-5">
              {priority.details.map(([label, text]) => (
                <div key={label}>
                  <dt className="font-medium">{label}</dt>
                  <dd className="mt-1 leading-7 text-muted-foreground">{text}</dd>
                </div>
              ))}
            </dl>
            <h3 className="mb-2 mt-6 font-medium">Related work</h3>
            {priority.related.length > 0 ? (
              <ul className="space-y-3 text-sm leading-6">
                {priority.related.map((item) => (
                  <li key={item.id}>
                    <Link className="font-medium underline underline-offset-4" to={item.href}>
                      {item.id}
                    </Link>{' '}
                    {item.summary}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No released investigation or finding in this area yet.
              </p>
            )}
          </div>
        </section>
      ))}
    </>
  );
}

export const Route = createFileRoute('/research/roadmap')({
  loader: () => getRoadmap(),
  head: () =>
    researchHead(
      '/roadmap',
      'Scientific roadmap',
      'Five standing research priorities, open questions, and measurement limits.',
    ),
  component: ResearchRoadmap,
});
