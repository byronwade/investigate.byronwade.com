import { createFileRoute, notFound } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { getPerson } from '#/features/console/data/getters';
import { PersonProfilePage } from '#/features/console/pages/person-profile-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/people/$personId')({
  component: Page,
  loader: ({ params }) => {
    const person = getPerson(params.caseId, params.personId);
    return person ? casePageTitle(params.caseId, person.name) : 'Person';
  },
  head: consoleHead,
});

function Page() {
  const { caseId, personId } = Route.useParams();
  const person = getPerson(caseId, personId);
  if (!person) {
    throw notFound();
  }
  return <PersonProfilePage caseId={caseId} personId={personId} />;
}
