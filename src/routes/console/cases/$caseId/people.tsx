import { createFileRoute } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { PeoplePage } from '#/features/console/pages/people-page';
import { consoleHead } from '#/features/console/route-meta';
import { getTregStatusFn, runTregResearchFn } from '#/features/console/server/treg-fn';

export const Route = createFileRoute('/console/cases/$caseId/people')({
  component: PeopleRoute,
  loader: async ({ params }) => ({
    title: casePageTitle(params.caseId, 'People'),
    tregStatus: await getTregStatusFn(),
  }),
  head: ({ loaderData }) => consoleHead({ loaderData: loaderData?.title }),
});

function PeopleRoute() {
  const { caseId } = Route.useParams();
  const { tregStatus } = Route.useLoaderData();
  return (
    <PeoplePage
      caseId={caseId}
      tregStatus={tregStatus}
      onRunResearch={(req) => runTregResearchFn({ data: req })}
    />
  );
}
