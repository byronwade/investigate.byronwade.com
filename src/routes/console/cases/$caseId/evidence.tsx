import { createFileRoute } from '@tanstack/react-router';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { EvidencePage } from '#/features/console/pages/evidence-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/evidence')({
  component: EvidenceRoute,
  loader: ({ params }) => casePageTitle(params.caseId, 'Evidence'),
  head: consoleHead,
});

function EvidenceRoute() {
  const { caseId } = Route.useParams();
  return <EvidencePage caseId={caseId} />;
}
