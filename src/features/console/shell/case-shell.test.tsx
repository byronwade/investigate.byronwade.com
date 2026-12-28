import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import { getCase } from '#/features/console/data/getters';
import { OverviewPage } from '#/features/console/pages/overview-page';

import { CaseShell } from './case-shell';

vi.mock('@tanstack/react-router', async () =>
  (await import('#/test/router-stub')).routerStub('/console/cases/northridge/overview'),
);

async function openMobileNav() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /^More$/i }));
  return screen.findByRole('dialog');
}

describe('CaseShell', () => {
  it('shows case number and primary nav labels', async () => {
    const caseRecord = getCase(DEFAULT_CASE_ID);
    if (!caseRecord) {
      throw new Error(`Expected fixture case ${DEFAULT_CASE_ID}`);
    }

    render(
      <CaseShell caseRecord={caseRecord}>
        <p>Main</p>
      </CaseShell>,
    );

    expect(screen.getAllByText(/245D-CG-3881127/).length).toBeGreaterThan(0);
    expect(screen.getByRole('navigation', { name: /^Case$/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /case primary/i })).toBeInTheDocument();
    expect(screen.getByText('Main')).toBeInTheDocument();

    const dialog = await openMobileNav();
    expect(within(dialog).getByRole('link', { name: /^This case$/i })).toBeInTheDocument();
  });

  it('marks the current case tab and sidebar link as active', async () => {
    const caseRecord = getCase(DEFAULT_CASE_ID);
    if (!caseRecord) {
      throw new Error(`Expected fixture case ${DEFAULT_CASE_ID}`);
    }

    render(
      <CaseShell caseRecord={caseRecord}>
        <p>Main</p>
      </CaseShell>,
    );

    const caseNav = screen.getByRole('navigation', { name: /^Case$/i });
    const overviewTab = within(caseNav).getByRole('link', { name: /^Overview$/i });
    expect(overviewTab).toHaveAttribute('aria-current', 'page');
    expect(overviewTab).toHaveAttribute('href', '/console/cases/northridge/overview');
    expect(overviewTab).toHaveClass('console-case-tab');

    const peopleTab = within(caseNav).getByRole('link', { name: /^People$/i });
    expect(peopleTab).not.toHaveAttribute('aria-current');
    expect(within(caseNav).getByRole('link', { name: 'Case chat' })).toHaveAttribute(
      'href',
      '/console/cases/northridge/chat',
    );

    const dialog = await openMobileNav();
    const thisCaseNav = within(dialog).getByRole('link', { name: /^This case$/i });
    expect(within(dialog).getByRole('link', { name: 'Case chat' })).toHaveAttribute(
      'href',
      '/console/cases/northridge/chat',
    );
    expect(thisCaseNav).toHaveAttribute('aria-current', 'page');
    expect(thisCaseNav).toHaveClass('console-destination');
    expect(thisCaseNav).toHaveAttribute('href', '/console/cases/northridge/overview');
  });

  it('renders overview rail in the shell rail slot via context', () => {
    const caseRecord = getCase(DEFAULT_CASE_ID);
    if (!caseRecord) {
      throw new Error(`Expected fixture case ${DEFAULT_CASE_ID}`);
    }

    render(
      <CaseShell caseRecord={caseRecord}>
        <OverviewPage caseId={DEFAULT_CASE_ID} />
      </CaseShell>,
    );

    const main = document.getElementById('console-main');
    expect(main).toBeTruthy();
    expect(main).toHaveTextContent('Techniques & access');

    expect(
      screen.getAllByRole('heading', { name: /Techniques at this level/i }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByRole('heading', { name: /Your access/i }).length).toBeGreaterThan(0);
  });
});
