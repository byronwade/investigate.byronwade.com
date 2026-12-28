import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AgencyShell } from './agency-shell';

vi.mock('@tanstack/react-router', async () =>
  (await import('#/test/router-stub')).routerStub('/console/command-center'),
);

async function openMobileNav() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /^More$/i }));
  return screen.findByRole('dialog');
}

describe('AgencyShell', () => {
  it('renders agency chrome without case tabs', async () => {
    render(
      <AgencyShell crumb="Command center">
        <p>Agency main</p>
      </AgencyShell>,
    );

    expect(screen.queryByRole('navigation', { name: /^Case$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /agency primary/i })).toBeInTheDocument();
    expect(screen.getAllByText('Command center').length).toBeGreaterThan(0);
    expect(screen.getByText('Agency main')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Paper reference' })).toHaveAttribute(
      'href',
      '/console/reference',
    );

    const dialog = await openMobileNav();
    expect(within(dialog).getByRole('link', { name: /^Intake/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Paper reference' })).toHaveAttribute(
      'href',
      '/console/reference',
    );
  });

  it('marks command center as the active sidebar link', async () => {
    render(
      <AgencyShell crumb="Command center">
        <p>Agency main</p>
      </AgencyShell>,
    );

    const dialog = await openMobileNav();
    expect(within(dialog).getByRole('link', { name: /^Command center$/i })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('exposes a mobile More control for the full destination sheet', () => {
    render(
      <AgencyShell crumb="Command center">
        <p>Agency main</p>
      </AgencyShell>,
    );

    expect(screen.getByRole('button', { name: /^More$/i })).toBeInTheDocument();
  });
});
