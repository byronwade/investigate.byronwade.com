import { createServerFn } from '@tanstack/react-start';

import { executeTregResearch, getTregConnectorStatus } from '#/lib/server/treg';
import { tregResearchRequestSchema } from '#/lib/shared/treg-research';

/** Server-only readiness check for the treg OSINT connector. */
export const getTregStatusFn = createServerFn({ method: 'GET' }).handler(async () => {
  return getTregConnectorStatus();
});

/** Server-only treg OSINT lookup entry point (never import from desktop or client bundles). */
export const runTregResearchFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => tregResearchRequestSchema.parse(data))
  .handler(async ({ data }) => {
    return executeTregResearch(data);
  });
