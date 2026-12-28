import { createFileRoute, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { researchHead } from '#/features/research/components/research-common';
import { ReportPage } from '#/features/research/components/research-report';

const getReportVersion = createServerFn({ method: 'GET' })
  .validator((input: unknown): { id: string; version: string } => {
    if (
      !input ||
      typeof input !== 'object' ||
      !('id' in input) ||
      typeof input.id !== 'string' ||
      !('version' in input) ||
      typeof input.version !== 'string'
    ) {
      throw new Error('Invalid report version identifier');
    }
    return { id: input.id, version: input.version };
  })
  .handler(async ({ data }) => {
    const { getResearchReportData } = await import('#/lib/server/research-view');
    return getResearchReportData(data.id, data.version);
  });

export const Route = createFileRoute('/research/$id/v/$version/')({
  loader: async ({ params }) => {
    const report = await getReportVersion({
      data: { id: params.id, version: params.version },
    });
    if (!report) throw notFound();
    return report;
  },
  head: ({ loaderData }) =>
    loaderData
      ? researchHead(loaderData.head.slug, loaderData.head.title, loaderData.head.description)
      : researchHead('', 'Not found', 'Investigation report not found.'),
  component: ResearchReportVersionRoute,
});

function ResearchReportVersionRoute() {
  const report = Route.useLoaderData();
  return <ReportPage report={report} />;
}
