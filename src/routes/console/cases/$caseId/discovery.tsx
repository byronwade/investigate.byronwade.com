import { createFileRoute, notFound } from '@tanstack/react-router';
import { getDiscovery } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { DiscoveryPage } from '#/features/console/pages/discovery-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/discovery')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getDiscovery(params.caseId)?.title ?? 'Discovery'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getDiscovery(caseId);
  if (!model) {
    throw notFound();
  }
  return <DiscoveryPage caseId={caseId} />;
}
