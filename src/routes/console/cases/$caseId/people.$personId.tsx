import { createFileRoute, notFound } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { getPerson } from '#/features/console/data/getters';
import { PersonProfilePage } from '#/features/console/pages/person-profile-page';
import { consoleHead } from '#/features/console/route-meta';
import { getTregStatusFn, runTregResearchFn } from '#/features/console/server/treg-fn';

export const Route = createFileRoute('/console/cases/$caseId/people/$personId')({
  component: Page,
  loader: async ({ params }) => {
    const person = getPerson(params.caseId, params.personId);
    return {
      title: person ? casePageTitle(params.caseId, person.name) : 'Person',
      tregStatus: await getTregStatusFn(),
    };
  },
  head: ({ loaderData }) => consoleHead({ loaderData: loaderData?.title }),
});

function Page() {
  const { caseId, personId } = Route.useParams();
  const { tregStatus } = Route.useLoaderData();
  const person = getPerson(caseId, personId);
  if (!person) {
    throw notFound();
  }
  return (
    <PersonProfilePage
      caseId={caseId}
      personId={personId}
      tregStatus={tregStatus}
      onRunResearch={(req) => runTregResearchFn({ data: req })}
    />
  );
}
