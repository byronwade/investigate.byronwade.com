import { createFileRoute, notFound } from '@tanstack/react-router';
import { getInvestigativePlan } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { PlanPage } from '#/features/console/pages/plan-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/plan')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getInvestigativePlan(params.caseId)?.title ?? 'Plan'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  if (!getInvestigativePlan(caseId)) {
    throw notFound();
  }
  return <PlanPage caseId={caseId} />;
}
