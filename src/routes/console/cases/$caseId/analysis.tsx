import { createFileRoute, notFound } from '@tanstack/react-router';
import { getAnalysisBoard } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { AnalysisPage } from '#/features/console/pages/analysis-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/analysis')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getAnalysisBoard(params.caseId)?.title ?? 'Analysis'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getAnalysisBoard(caseId);
  if (!model) {
    throw notFound();
  }
  return <AnalysisPage caseId={caseId} />;
}
