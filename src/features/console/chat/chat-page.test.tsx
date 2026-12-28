import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCase } from '#/features/console/data/getters';
import { ConsoleToastProvider } from '#/features/console/ui/console-toast';
import { ChatPage } from './chat-page';
import { emptyThread } from './threads';

vi.mock('@tanstack/react-router', () => ({
  useHydrated: () => true,
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

function openChat() {
  const record = getCase('northridge');
  if (!record) throw new Error('Missing fixture');
  return render(
    <ConsoleToastProvider>
      <ChatPage caseRecord={record} />
    </ConsoleToastProvider>,
  );
}
const composer = () => screen.getByRole('textbox', { name: 'Ask the case' });

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('case chat', () => {
  it('keeps unaffected drafts when another thread references an unavailable record', () => {
    const key = 'investigate.chat.v1.northridge';
    const stale = {
      ...emptyThread('stale'),
      turns: [
        {
          id: 'removed',
          scope: [],
          question: 'What happened?',
          answer: { kind: 'device', ids: ['removed-record'], text: 'Stale draft' },
        },
      ],
    };
    const keep = { ...emptyThread('keep'), draft: { question: 'Invoice?', scope: ['finding-2'] } };
    sessionStorage.setItem(key, JSON.stringify([stale, keep]));
    const view = openChat();
    expect(composer()).toHaveValue('Invoice?');
    expect(screen.getByRole('button', { name: 'Remove Finding 2' })).toBeVisible();
    expect(screen.getByText(/Some threads could not be restored/)).toBeVisible();
    expect(screen.queryByText('Stale draft')).not.toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(key) ?? 'null')).toEqual([keep]);
    view.unmount();
    openChat();
    expect(composer()).toHaveValue('Invoice?');
    expect(screen.queryByText(/Some threads could not be restored/)).not.toBeInTheDocument();
  });

  it.each(['stop', 'timeout'])(
    'unlocks a stalled on-device check on %s and ignores a late result',
    async (reason) => {
      const user = userEvent.setup();
      let resume = () => {};
      const pending = new Promise<string>((resolve) => {
        resume = () => resolve('available');
      });
      const availability = vi.fn(() => pending).mockResolvedValueOnce('available');
      const create = vi.fn();
      vi.stubGlobal('LanguageModel', { availability, create });
      openChat();
      await user.click(screen.getByRole('button', { name: 'Case search' }));
      await user.click(await screen.findByRole('menuitem', { name: /On-device AI/ }));
      vi.useFakeTimers();
      fireEvent.change(composer(), { target: { value: 'Invoice?' } });
      fireEvent.keyDown(composer(), { key: 'Enter' });
      expect(availability).toHaveBeenCalledTimes(2);
      const start = screen.getByRole('button', { name: 'New thread' });
      expect(start).toBeDisabled();
      if (reason === 'stop') fireEvent.click(screen.getByRole('button', { name: 'Stop drafting' }));
      else
        act(() => {
          vi.advanceTimersByTime(45_000);
        });
      expect(start).toBeEnabled();
      expect(screen.getByRole('log')).toHaveTextContent(
        reason === 'stop' ? /Draft stopped/ : /On-device drafting failed/,
      );
      fireEvent.click(start);
      fireEvent.change(composer(), { target: { value: 'Keep this text' } });
      await act(async () => {
        resume();
        await pending;
      });
      expect(create).not.toHaveBeenCalled();
      expect(screen.queryByRole('log')).not.toBeInTheDocument();
      expect(composer()).toHaveValue('Keep this text');
    },
  );

  it('keeps multiline drafts, submits once and lets a reader inspect a citation', async () => {
    const user = userEvent.setup();
    const view = openChat();
    expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled();
    await user.type(composer(), '   {Enter}');
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    await user.clear(composer());
    await user.paste('Explain');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    await user.paste('invoice 8812');
    expect(composer()).toHaveValue('Explain\ninvoice 8812');
    fireEvent.keyDown(composer(), { key: 'Enter', isComposing: true });
    expect(composer()).toHaveValue('Explain\ninvoice 8812');
    await user.keyboard('{Enter}');
    const log = screen.getByRole('log');
    expect(within(log).getAllByText(/11 days/i)).toHaveLength(2);
    expect(composer()).toHaveValue('');
    await user.click(within(log).getByRole('button', { name: /Inspect DE-1183/ }));
    expect(
      within(screen.getByRole('dialog')).getByRole('link', { name: /Open Evidence/ }),
    ).toHaveAttribute('href', '/console/cases/northridge/evidence');
    await user.keyboard('{Escape}');
    fireEvent.change(composer(), { target: { value: 'Draft only' } });
    view.unmount();
    openChat();
    expect(await screen.findByDisplayValue('Draft only')).toBeVisible();
    expect(screen.getByRole('log')).toHaveTextContent('8812');
  });

  it('keeps a second version and the original draft separately', async () => {
    const user = userEvent.setup();
    openChat();
    await user.click(composer());
    await user.paste('What about Dunn?');
    await user.keyboard('{Enter}');
    await user.paste('Unsaved idea');
    await user.click(screen.getByRole('button', { name: 'Edit as new branch' }));
    expect(composer()).toHaveValue('What about Dunn?');
    await user.clear(composer());
    await user.type(composer(), 'Vance{Enter}');
    expect(screen.getByRole('log')).toHaveTextContent(/Signed 3 of 4/);
    await user.click(screen.getByRole('button', { name: 'Return to original thread' }));
    expect(composer()).toHaveValue('Unsaved idea');
    expect(screen.getByRole('log')).toHaveTextContent('Dunn');
    expect(screen.getByRole('log')).not.toHaveTextContent(/Signed 3 of 4/);
    await user.click(screen.getByRole('button', { name: 'Next version' }));
    expect(screen.getByRole('log')).toHaveTextContent(/Signed 3 of 4/);
    await user.click(screen.getByRole('button', { name: 'Previous version' }));
    expect(composer()).toHaveValue('Unsaved idea');
  });

  it('keeps the thread functional with storage disabled and recovers from copy failure', async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota');
    });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'));
    openChat();
    await user.type(composer(), 'Dunn{Enter}');
    expect(await screen.findByText(/history.*unavailable/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Copy answer with sources' }));
    expect(await screen.findByText(/copy failed/i)).toBeVisible();
    expect(screen.getByRole('log')).toHaveTextContent('Dunn');
  });

  it('allows a single citation to be carried into a follow-up without losing the draft', async () => {
    const user = userEvent.setup();
    openChat();
    await user.click(composer());
    await user.paste('Why was invoice 8812 flagged?');
    await user.keyboard('{Enter}');
    await user.paste('Explain this');
    await user.click(screen.getByRole('button', { name: /Inspect DE-1183/ }));
    await user.click(screen.getByRole('button', { name: 'Use this source' }));
    expect(composer()).toHaveValue('Explain this');
    expect(await screen.findByRole('button', { name: 'Remove DE-1183' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Send question' }));
    const second = screen.getByRole('article', { name: 'Exchange 2' });
    expect(second).toHaveTextContent('Vendor invoice 8812');
    expect(second).not.toHaveTextContent('11 days');
  });

  it('does not pass a human decision to a browser model', async () => {
    const user = userEvent.setup();
    const create = vi.fn();
    vi.stubGlobal('LanguageModel', { availability: async () => 'available', create });
    openChat();
    await user.click(screen.getByRole('button', { name: 'Case search' }));
    await user.click(await screen.findByRole('menuitem', { name: /On-device AI/ }));
    expect(screen.getByRole('button', { name: 'On-device AI' })).toBeVisible();
    await user.click(composer());
    await user.paste('Approve this warrant');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('log')).toHaveTextContent(/human review/i);
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Open approvals/i })).toHaveAttribute(
      'href',
      '/console/cases/northridge/approvals',
    );
  });

  it('keeps typed text intact when dismissing a picker and blocks accidental unresolved mentions', async () => {
    const user = userEvent.setup();
    openChat();
    await user.type(composer(), 'Review Vance');
    for (const name of ['Add a case source', 'Quick prompts']) {
      await user.click(screen.getByRole('button', { name }));
      expect(screen.getByRole('listbox')).toBeVisible();
      await user.keyboard('{Escape}');
      expect(composer()).toHaveValue('Review Vance');
      expect(composer()).toHaveFocus();
    }
    await user.type(composer(), ' @unlisted{Enter}');
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    expect(screen.getByText(/No matches/)).toBeVisible();
  });
});
