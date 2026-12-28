import { createFileRoute, Link } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ResearchChart } from '#/features/research/components/research-chart';
import {
  ReadLink,
  ResearchCallout,
  ReviewBadges,
  researchHead,
  Section,
} from '#/features/research/components/research-common';

const getOverview = createServerFn({ method: 'GET' }).handler(async () => {
  const { getResearchOverviewData } = await import('#/lib/server/research-view');
  return getResearchOverviewData();
});

function ResearchOverview() {
  const data = Route.useLoaderData();

  return (
    <>
      <section className="grid items-center gap-8 py-9 sm:gap-10 sm:py-16 lg:grid-cols-2 lg:gap-16">
        <div>
          <p className="mb-5 flex items-center gap-3 text-sm font-medium text-muted-foreground">
            <span className="h-px w-8 bg-primary" aria-hidden="true" /> Scientific record
          </p>
          <h1 className="font-display max-w-xl text-balance text-5xl font-semibold leading-[var(--leading-tight)] tracking-tight sm:text-6xl">
            {data.headline}
          </h1>
          <p className="mt-6 max-w-lg text-pretty text-lg leading-8 text-muted-foreground">
            {data.intro}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" asChild>
              <Link to="/research/findings">
                Explore findings <span aria-hidden="true">→</span>
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to="/research/experiments">Inspect experiments</Link>
            </Button>
          </div>
        </div>
        {data.chartStudies.length > 0 ? (
          <ResearchChart studies={data.chartStudies} />
        ) : (
          <aside className="surface p-6 sm:p-8" aria-label="Research status snapshot">
            <p className="font-mono text-xs text-muted-foreground">INITIAL BASELINE</p>
            <h2 className="mt-2 font-display text-2xl font-semibold">
              Execution disabled by default
            </h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">{data.snapshotBody}</p>
          </aside>
        )}
      </section>

      {data.negative ? (
        <ResearchCallout tone="warning" title={data.negative.title} className="mb-12">
          <p>
            {data.negative.text}{' '}
            <Link className="font-medium underline underline-offset-4" to={data.negative.href}>
              Read the counterexample
            </Link>
          </p>
        </ResearchCallout>
      ) : null}

      <Section id="investigations" title="Investigation reports">
        <p className="max-w-3xl leading-7 text-muted-foreground">{data.summaryLine}</p>
        <ul className="divide-y divide-border">
          {data.completedItems.map((item) => (
            <li key={item.id}>
              <Link
                to={item.href}
                className="group grid grid-cols-[1fr_auto] items-center gap-4 py-6 no-underline sm:grid-cols-[10rem_1fr_auto_auto] sm:gap-6"
              >
                <div className="font-mono text-xs text-muted-foreground">
                  <span className="text-foreground">{item.id}</span>
                  <span className="mt-1.5 block">{item.completedLabel}</span>
                </div>
                <div className="col-span-2 row-start-2 space-y-2 sm:col-span-1 sm:row-auto">
                  <h3 className="text-xl font-semibold tracking-tight group-hover:underline group-hover:underline-offset-4">
                    {item.title}
                  </h3>
                  <ReviewBadges badges={item.badges} />
                </div>
                <div className="text-right">
                  <p className="font-mono text-lg font-medium tabular-nums">{item.meanPoints}</p>
                  <span className="text-xs text-muted-foreground">Panel mean</span>
                </div>
                <span className="hidden text-muted-foreground sm:block" aria-hidden="true">
                  ›
                </span>
              </Link>
            </li>
          ))}
          {data.otherItems.map((item) => (
            <li className="py-6" key={item.id}>
              <Link
                className="group grid items-start gap-3 no-underline sm:grid-cols-[10rem_1fr_auto] sm:gap-6"
                to={item.href}
              >
                <div className="space-y-2">
                  <span className="block font-mono text-xs">{item.id}</span>
                  <Badge variant="outline" className="capitalize">
                    {item.status}
                  </Badge>
                </div>
                <h3 className="max-w-3xl text-lg font-medium leading-7 group-hover:underline group-hover:underline-offset-4">
                  {item.question}
                </h3>
                <span
                  className="hidden self-center text-muted-foreground sm:block"
                  aria-hidden="true"
                >
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <div className="grid gap-x-16 lg:grid-cols-2">
        <Section id="method" title="How we test a claim">
          {data.methodParagraphs.map((paragraph) => (
            <p key={paragraph} className="leading-7 text-muted-foreground">
              {paragraph}
            </p>
          ))}
          <ReadLink href="/research/timeline">Follow the research history</ReadLink>
        </Section>
        <Section id="priorities" title="Five research priorities">
          <ol className="space-y-3">
            {data.priorityTitles.map((title, idx) => (
              <li key={title} className="flex gap-4">
                <span className="pt-1 font-mono text-xs text-muted-foreground">0{idx + 1}</span>
                <Link
                  className="font-medium hover:underline hover:underline-offset-4"
                  to="/research/roadmap"
                  hash={`priority-${idx + 1}`}
                >
                  {title}
                </Link>
              </li>
            ))}
          </ol>
          <ReadLink href="/research/roadmap">Open the scientific roadmap</ReadLink>
        </Section>
      </div>
    </>
  );
}

export const Route = createFileRoute('/research/')({
  loader: () => getOverview(),
  head: () =>
    researchHead(
      '',
      'Research',
      'Explore the Investigate scientific record, proposed protocols, and signed publication history.',
    ),
  component: ResearchOverview,
});
