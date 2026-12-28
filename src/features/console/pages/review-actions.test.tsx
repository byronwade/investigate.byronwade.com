import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ApprovalsPage } from './approvals-page';
import { ClosurePage } from './closure-page';
import { IntakePage } from './intake-page';
import { OverviewPage } from './overview-page';

vi.mock('@tanstack/react-router', async () => (await import('#/test/router-stub')).routerStub());

it('restores dismissed tips in the original order, including the active selection', async () => {
  const user = userEvent.setup();
  render(<IntakePage />);
  const tip = () => screen.queryByRole('button', { name: /^TIP-2026-1184/ });
  expect(tip()).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('button', { name: 'Decline' }));
  expect(tip()).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Refer' }));
  await user.click(screen.getByRole('button', { name: /Undo/ }));
  await user.click(screen.getByRole('button', { name: /Undo.*TIP-2026-1184/ }));
  expect(tip()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull();
});

it('can undo a local decision about a human-only item', async () => {
  const user = userEvent.setup();
  render(<OverviewPage caseId="northridge" />);
  const review = () => screen.queryByRole('button', { name: /Review: Accept finding 1/ });
  await user.click(screen.getByRole('button', { name: /Reject: Accept finding 1/ }));
  expect(review()).toBeNull();
  await user.click(screen.getByRole('button', { name: /Undo.*Accept finding 1/ }));
  expect(review()).toBeInTheDocument();
});

it('can restore a deferred approval', async () => {
  const user = userEvent.setup();
  render(<ApprovalsPage caseId="northridge" />);
  const [defer] = screen.getAllByRole('button', { name: 'Defer' });
  if (!defer) throw new Error('Missing first approval');
  await user.click(defer);
  expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: /Undo.*Role elevation/ }));
  expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(2);
});

it('keeps a closed checklist consistent and lets the user undo closure', async () => {
  const user = userEvent.setup();
  render(<ClosurePage caseId="northridge" />);
  const evidence = screen.getByRole('button', { name: /Evidence disposition/ });
  expect(screen.getByRole('button', { name: 'Close blocked' })).toBeDisabled();
  await user.click(evidence);
  await user.click(screen.getByRole('button', { name: /Prosecution handoff/ }));
  await user.click(screen.getByRole('button', { name: 'Close case' }));
  expect(evidence).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Undo closure' }));
  await user.click(evidence);
  expect(screen.getByRole('button', { name: 'Close blocked' })).toBeDisabled();
});
