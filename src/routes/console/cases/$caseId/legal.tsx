import { createFileRoute, notFound } from '@tanstack/react-router';
import { getLegalProcess } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { LegalPage } from '#/features/console/pages/legal-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/legal')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getLegalProcess(params.caseId)?.title ?? 'Legal'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getLegalProcess(caseId);
  if (!model) {
    throw notFound();
  }
  return <LegalPage caseId={caseId} />;
}
