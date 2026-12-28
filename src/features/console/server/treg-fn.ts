import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader } from '@tanstack/react-start/server';

import {
  authorizeTregWebOperator,
  buildPolicyBlockedWebResponse,
  executeTregResearch,
  getTregConnectorStatus,
  getUnauthorizedTregStatus,
} from '#/lib/server/treg';
import { tregResearchRequestSchema } from '#/lib/shared/treg-research';

/** Server-only readiness check for the treg OSINT connector. */
export const getTregStatusFn = createServerFn({ method: 'GET' }).handler(async () => {
  if (!authorizeTregWebOperator(getRequestHeader('authorization'))) {
    return getUnauthorizedTregStatus();
  }
  return getTregConnectorStatus();
});

/** Server-only treg OSINT lookup entry point (never import from desktop or client bundles). */
export const runTregResearchFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => tregResearchRequestSchema.parse(data))
  .handler(async ({ data }) => {
    if (!authorizeTregWebOperator(getRequestHeader('authorization'))) {
      return buildPolicyBlockedWebResponse(data.operation);
    }
    return executeTregResearch(data);
  });
