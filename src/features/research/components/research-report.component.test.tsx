import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getResearchReportData } from '#/lib/server/research-view';
import { ReportPage } from './research-report';

async function renderReport(id: string) {
  const report = getResearchReportData(id);
  if (!report) throw new Error(`Missing baseline report ${id}`);
  const rootRoute = createRootRoute({ component: () => <ReportPage report={report} /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <ReportPage report={report} />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

describe('ReportPage', () => {
  it('renders the proposed baseline question without manifest downloads', async () => {
    await renderReport('INV-RES-0001');
    expect(screen.getByRole('heading', { name: /Proposed question/i })).toBeVisible();
    expect(screen.getByText(/Awaiting independent review/)).toBeVisible();
    expect(screen.queryByRole('link', { name: /Download manifest/i })).toBeNull();
  });
});
