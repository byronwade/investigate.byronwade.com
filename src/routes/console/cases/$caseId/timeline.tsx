import { createFileRoute } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { TimelinePage } from '#/features/console/pages/timeline-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/timeline')({
  component: TimelineRoute,
  loader: ({ params }) => casePageTitle(params.caseId, 'Timeline'),
  head: consoleHead,
});

function TimelineRoute() {
  const { caseId } = Route.useParams();
  return <TimelinePage caseId={caseId} />;
}
