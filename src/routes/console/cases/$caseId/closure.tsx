import { createFileRoute, notFound } from '@tanstack/react-router';
import { getClosure } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { ClosurePage } from '#/features/console/pages/closure-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/closure')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getClosure(params.caseId)?.title ?? 'Closure'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getClosure(caseId);
  if (!model) {
    throw notFound();
  }
  return <ClosurePage caseId={caseId} />;
}
