import { createFileRoute, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { researchHead } from '#/features/research/components/research-common';
import { ReportPage } from '#/features/research/components/research-report';

const getReport = createServerFn({ method: 'GET' })
  .validator((input: unknown): { id: string } => {
    if (!input || typeof input !== 'object' || !('id' in input) || typeof input.id !== 'string') {
      throw new Error('Invalid report identifier');
    }
    return { id: input.id };
  })
  .handler(async ({ data }) => {
    const { getResearchReportData } = await import('#/lib/server/research-view');
    return getResearchReportData(data.id);
  });

export const Route = createFileRoute('/research/$id/')({
  loader: async ({ params }) => {
    const report = await getReport({ data: { id: params.id } });
    if (!report) throw notFound();
    return report;
  },
  head: ({ loaderData }) =>
    loaderData
      ? researchHead(loaderData.head.slug, loaderData.head.title, loaderData.head.description)
      : researchHead('', 'Not found', 'Investigation report not found.'),
  component: ResearchReportRoute,
});

function ResearchReportRoute() {
  const report = Route.useLoaderData();
  return <ReportPage report={report} />;
}
