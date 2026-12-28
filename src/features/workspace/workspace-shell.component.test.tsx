import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { WorkspaceShell } from './workspace-shell';

describe('WorkspaceShell', () => {
  it('renders Master Prompt §3 sidebar destinations without permanent tool nav items', async () => {
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Northridge Harbor/i })).toBeInTheDocument();
    });

    for (const label of [
      'New chat',
      'Search',
      'Activity',
      'Cases',
      'Subjects',
      'Evidence',
      'Sources',
      'Library',
      'Workspaces',
      'Connections',
      'Settings',
    ]) {
      expect(
        screen.getAllByRole('button', { name: new RegExp(`^${label}`, 'i') }).length,
      ).toBeGreaterThan(0);
    }

    expect(screen.queryByRole('button', { name: /^OCR$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Video Analysis$/i })).not.toBeInTheDocument();
  });

  it('routes natural language chat objectives and opens dynamic artifacts', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'verify vault integrity hashes');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Custody & Integrity/i })).toBeInTheDocument();
    });
  });

  it('supports non-destructive Photo Lab redaction with undo and redo', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Investigative objective/i })).toBeInTheDocument();
    });

    const input = screen.getByRole('textbox', { name: /Investigative objective/i });
    await user.type(input, 'open photo redact');
    await user.click(screen.getByRole('button', { name: /^Run$/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /\+ Blackout box/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /\+ Blackout box/i }));
    expect(screen.getByLabelText(/Redaction box 1/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Undo enhancement/i }));
    expect(screen.queryByLabelText(/Redaction box 1/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Redo enhancement/i }));
    expect(screen.getByLabelText(/Redaction box 1/i)).toBeInTheDocument();
  });

  it('navigates to Connections and displays engine availability honestly', async () => {
    const user = userEvent.setup();
    render(<WorkspaceShell />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Connections$/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Connections$/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Engines & connections/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/browser-preview/i)).toBeInTheDocument();
  });
});
