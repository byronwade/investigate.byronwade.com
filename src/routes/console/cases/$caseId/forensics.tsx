import { createFileRoute, notFound } from '@tanstack/react-router';
import { getForensics } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { ForensicsPage } from '#/features/console/pages/forensics-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/forensics')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getForensics(params.caseId)?.title ?? 'Forensics'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getForensics(caseId);
  if (!model) {
    throw notFound();
  }
  return <ForensicsPage caseId={caseId} />;
}
