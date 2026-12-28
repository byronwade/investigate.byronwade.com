import { createFileRoute, notFound } from '@tanstack/react-router';
import { getDigitalEvidence } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { DigitalPage } from '#/features/console/pages/digital-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/digital')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getDigitalEvidence(params.caseId)?.title ?? 'Digital'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getDigitalEvidence(caseId);
  if (!model) {
    throw notFound();
  }
  return <DigitalPage caseId={caseId} />;
}
