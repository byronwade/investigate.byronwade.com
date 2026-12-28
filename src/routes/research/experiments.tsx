import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { ResearchChart } from '#/features/research/components/research-chart';
import {
  Heading,
  ManifestLink,
  ReadLink,
  ReviewBadges,
  researchHead,
  Section,
} from '#/features/research/components/research-common';
import { Comparison, Context, Pairs } from '#/features/research/components/research-observations';

const getExperiments = createServerFn({ method: 'GET' }).handler(async () => {
  const { getResearchExperimentsData } = await import('#/lib/server/research-view');
  return getResearchExperimentsData();
});

function ResearchExperiments() {
  const data = Route.useLoaderData();
  return (
    <>
      <Heading title="Experiments">{data.intro}</Heading>
      {data.studies.length > 0 ? (
        <>
          <div className="grid items-center gap-9 pb-12 lg:grid-cols-2 lg:gap-16">
            <ResearchChart studies={data.chartStudies} />
            <div className="space-y-5 leading-7 text-muted-foreground">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground">
                What counts as a verified link?
              </h2>
              {data.explainerParagraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </div>
          <Section title="Sensitivity comparison" id="comparison">
            <Comparison rows={data.comparisonRows} />
          </Section>
          {data.studies.map((study) => (
            <Section key={study.id} id={study.id} title={study.title}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ReviewBadges badges={study.badges} />
                <ManifestLink href={study.manifestHref} />
              </div>
              <Pairs rows={study.panelRows} />
              <details className="rounded-lg border border-border px-4">
                <summary className="cursor-pointer py-4 text-sm font-medium">
                  Configuration, hardware and software
                </summary>
                <Context rows={study.contextRows} />
              </details>
              <ReadLink href={study.reproduceHref}>Reproduce {study.id}</ReadLink>
            </Section>
          ))}
        </>
      ) : (
        <div className="surface space-y-3 p-8">
          <h2 className="font-display text-2xl font-semibold">
            No released experiment records yet
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{data.emptyBody}</p>
        </div>
      )}
    </>
  );
}

export const Route = createFileRoute('/research/experiments')({
  loader: () => getExperiments(),
  head: () =>
    researchHead(
      '/experiments',
      'Experiments',
      'Compare paired integrity-verification measurements and download public manifests.',
    ),
  component: ResearchExperiments,
});
