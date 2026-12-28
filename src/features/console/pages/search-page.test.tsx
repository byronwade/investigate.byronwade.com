import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SearchPage } from './search-page';

vi.mock('@tanstack/react-router', async () => (await import('#/test/router-stub')).routerStub());

describe('SearchPage', () => {
  it('renders fixture hits and filters by kind', async () => {
    const user = userEvent.setup();
    render(<SearchPage />);

    expect(screen.getByRole('heading', { name: /Search results/i })).toBeInTheDocument();
    expect(screen.getByText(/Vendor invoice 8812/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Hidden by clearance/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /^People$/i }));
    expect(screen.getByText(/Vance, Curtis A\./i)).toBeInTheDocument();
    expect(screen.queryByText(/Vendor invoice 8812/i)).not.toBeInTheDocument();
    expect(screen.getByText(/1 of 5 visible/)).toBeInTheDocument();
    await user.clear(screen.getByRole('textbox', { name: 'Search records' }));
    await user.click(screen.getByRole('button', { name: 'Runs' }));
    expect(screen.getByRole('heading', { name: /RUN 8841/ })).toBeInTheDocument();
    expect(screen.queryByText(/Vance, Curtis/)).not.toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Search records' }), 'absent');
    expect(screen.getByText(/0 of 5 visible/)).toBeInTheDocument();
    expect(screen.getByText('No search hits')).toBeInTheDocument();
  });
});
