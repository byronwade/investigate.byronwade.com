import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getMediaWorkbench } from '#/features/console/data/agency-getters';
import { MediaWorkbenchPage } from './media-workbench-page';

afterEach(() => vi.useRealTimers());

it('bounds skips, pauses at the end, and restarts the preview', () => {
  vi.useFakeTimers();
  const model = getMediaWorkbench('video-review');
  if (!model) throw new Error('Missing video fixture');
  render(<MediaWorkbenchPage model={model} />);
  const control = (name: string) => screen.getByRole('button', { name });
  const progress = screen.getByRole('progressbar', { name: 'Clip position' });
  fireEvent.click(control('Skip back'));
  expect(progress).toHaveAttribute('value', '0');
  fireEvent.click(control('Skip forward'));
  fireEvent.click(control('Play'));
  act(() => {
    vi.advanceTimersByTime(174_000);
  });
  expect(progress).toHaveAttribute('value', '184');
  expect(screen.getByText(/Playback complete/)).toBeInTheDocument();
  fireEvent.click(control('Play'));
  expect(progress).toHaveAttribute('value', '0');
  act(() => {
    vi.advanceTimersByTime(2_000);
  });
  fireEvent.click(control('Pause'));
  act(() => {
    vi.advanceTimersByTime(2_000);
  });
  expect(progress).toHaveAttribute('value', '2');
});
