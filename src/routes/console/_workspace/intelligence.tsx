import { createFileRoute } from '@tanstack/react-router';

import { IntelligencePage } from '#/features/console/pages/intelligence-page';
import { getTregStatusFn, runTregResearchFn } from '#/features/console/server/treg-fn';

export const Route = createFileRoute('/console/_workspace/intelligence')({
  loader: async () => getTregStatusFn(),
  component: IntelligenceRoute,
  head: () => ({
    meta: [{ title: 'Intelligence · Investigation Console' }],
  }),
});

function IntelligenceRoute() {
  const tregStatus = Route.useLoaderData();
  return (
    <IntelligencePage
      tregStatus={tregStatus}
      onRunResearch={(req) => runTregResearchFn({ data: req })}
    />
  );
}
