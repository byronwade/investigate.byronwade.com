import { createFileRoute, notFound } from '@tanstack/react-router';
import { getInterviewTranscript } from '#/features/console/data/agency-getters';
import { casePageTitle } from '#/features/console/data/case-page-title';
import { InterviewPage } from '#/features/console/pages/interview-page';
import { consoleHead } from '#/features/console/route-meta';

export const Route = createFileRoute('/console/cases/$caseId/interview')({
  component: Page,
  loader: ({ params }) =>
    casePageTitle(params.caseId, getInterviewTranscript(params.caseId)?.title ?? 'Interview'),
  head: consoleHead,
});

function Page() {
  const { caseId } = Route.useParams();
  const model = getInterviewTranscript(caseId);
  if (!model) {
    throw notFound();
  }
  return <InterviewPage caseId={caseId} />;
}
