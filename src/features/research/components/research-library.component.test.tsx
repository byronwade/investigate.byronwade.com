import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { type Finding, ResearchLibrary } from './research-library';

async function renderWithRouter(ui: React.ReactElement) {
  const rootRoute = createRootRoute({ component: () => ui });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => ui,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
}

const sampleItems: Finding[] = [
  {
    study: 'INV-RES-0001',
    title: 'Custody prefix changed mean recovery by +89.63 pp',
    text: 'Structured verification preserved more links on all eight synthetic inputs.',
    labels: ['Supported', 'Preliminary'],
    href: '/research/INV-RES-0001/v/1#results',
    evidence: '/research/INV-RES-0001/v/1/manifest.json',
  },
  {
    study: 'INV-RES-0002',
    title: 'Cross-ref suffix changed mean recovery by −5.72 pp',
    text: 'Flat hashing won on trailing edits.',
    labels: ['Negative', 'Rejected'],
    href: '/research/INV-RES-0002/v/1#results',
    evidence: '/research/INV-RES-0002/v/1/manifest.json',
  },
];

describe('ResearchLibrary', () => {
  it('filters by query and label and restores via clear button', async () => {
    const user = userEvent.setup();
    await renderWithRouter(<ResearchLibrary items={sampleItems} />);

    expect(screen.getByRole('status')).toHaveTextContent('2 entries');
    await user.click(screen.getByRole('button', { name: 'Negative' }));
    expect(screen.getByRole('status')).toHaveTextContent('1 entry');
    expect(screen.getByText(/Cross-ref suffix/)).toBeVisible();

    await user.type(screen.getByRole('searchbox', { name: 'Search findings' }), 'unmatched-xyz');
    expect(screen.getByText('No matching findings')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 entries');
  });

  it('shows honest empty message when no completed findings exist', async () => {
    await renderWithRouter(<ResearchLibrary items={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('0 entries');
    expect(screen.getByText(/No completed studies have been published yet/)).toBeVisible();
  });
});
