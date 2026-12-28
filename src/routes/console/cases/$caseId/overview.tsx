import { createFileRoute } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { OverviewPage } from '#/features/console/pages/overview-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/overview')({
  component: OverviewRoute,
  loader: ({ params }) => casePageTitle(params.caseId, 'Overview'),
  head: consoleHead,
});

function OverviewRoute() {
  const { caseId } = Route.useParams();
  return <OverviewPage key={caseId} caseId={caseId} />;
}
