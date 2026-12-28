import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { getOverview } from '#/features/console/data/getters';
import { OverviewRailPanel } from '#/features/console/ui/overview-rail-panel';

import { OverviewPage } from './overview-page';

vi.mock('@tanstack/react-router', async () => (await import('#/test/router-stub')).routerStub());

function renderOverview(caseId = 'northridge') {
  return render(<OverviewPage caseId={caseId} />);
}

describe('OverviewPage', () => {
  it('renders case title and human-only gate copy', () => {
    renderOverview();
    expect(screen.getByRole('heading', { name: /Northridge/i })).toBeInTheDocument();
    expect(screen.getByText(/decisions are human-only/i)).toBeInTheDocument();
  });

  it('exposes unique human-only action labels', () => {
    renderOverview();
    expect(
      screen.getByRole('button', {
        name: /Review: Accept finding 1 as potentially exculpatory/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /Reject: Elevate Osei from person of interest/i,
      }),
    ).toBeInTheDocument();
  });

  it('renders both inspector groups on the server, before hydration', () => {
    const overview = getOverview('northridge');
    if (!overview) throw new Error('Missing Northridge fixture');
    const html = renderToString(<OverviewRailPanel rail={overview.rail} />);
    expect(html).toContain('Techniques at this level');
    expect(html).toContain('Your access');
  });

  it('exposes a compact techniques section for narrow viewports', () => {
    renderOverview();
    expect(screen.getByRole('heading', { name: /Techniques & access/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New lead/i })).toHaveAttribute(
      'href',
      '/console/cases/northridge/leads',
    );
  });
});
