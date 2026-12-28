import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActionButton } from './action-button';

describe('ActionButton', () => {
  it('renders accessible name and handles clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<ActionButton onClick={onClick}>Save</ActionButton>);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('type', 'button');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('retains the submit type and disabled state while work is pending', async () => {
    const onClick = vi.fn();
    render(
      <ActionButton type="submit" disabled aria-busy="true" onClick={onClick}>
        Sending
      </ActionButton>,
    );
    const button = screen.getByRole('button', { name: 'Sending' });
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toBeDisabled();
    await userEvent.setup().click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
