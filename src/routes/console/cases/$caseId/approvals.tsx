import { createFileRoute, notFound } from '@tanstack/react-router';
import { getApprovals } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { ApprovalsPage } from '#/features/console/pages/approvals-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/approvals')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getApprovals(params.caseId)?.title ?? 'Approvals'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getApprovals(caseId);
  if (!model) {
    throw notFound();
  }
  return <ApprovalsPage caseId={caseId} />;
}
