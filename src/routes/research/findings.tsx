import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { Heading, researchHead } from '#/features/research/components/research-common';
import { ResearchLibrary } from '#/features/research/components/research-library';

const getFindings = createServerFn({ method: 'GET' }).handler(async () => {
  const { getResearchFindingsData } = await import('#/lib/server/research-view');
  return getResearchFindingsData();
});

function ResearchFindings() {
  const { items } = Route.useLoaderData();
  return (
    <>
      <Heading title="Scientific findings">
        Search released observations and their limits. Support applies only to the tested synthetic
        panel.
      </Heading>
      <ResearchLibrary items={items} />
    </>
  );
}

export const Route = createFileRoute('/research/findings')({
  loader: () => getFindings(),
  head: () =>
    researchHead(
      '/findings',
      'Findings',
      'Search supported and rejected hypotheses, contrary observations, and limitations.',
    ),
  component: ResearchFindings,
});
