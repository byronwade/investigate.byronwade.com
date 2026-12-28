import { createFileRoute } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { PeoplePage } from '#/features/console/pages/people-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/people')({
  component: PeopleRoute,
  loader: ({ params }) => casePageTitle(params.caseId, 'People'),
  head: consoleHead,
});

function PeopleRoute() {
  const { caseId } = Route.useParams();
  return <PeoplePage caseId={caseId} />;
}
