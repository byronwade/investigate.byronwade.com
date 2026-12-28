import { createFileRoute } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { LeadsPage } from '#/features/console/pages/leads-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/leads')({
  component: LeadsRoute,
  loader: ({ params }) => casePageTitle(params.caseId, 'Leads'),
  head: consoleHead,
});

function LeadsRoute() {
  const { caseId } = Route.useParams();
  return <LeadsPage caseId={caseId} />;
}
