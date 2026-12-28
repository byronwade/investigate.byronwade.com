import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { type ChatIntent, ChatIntentContext } from '#/features/console/chat/chat-intent';
import consoleCss from '#/features/console/styles/console.css?url';

export const Route = createFileRoute('/console')({
  component: ConsoleLayout,
  head: () => ({
    meta: [
      { title: 'Investigation Console · Investigate' },
      { name: 'description', content: 'Review cases, evidence and investigative decisions.' },
    ],
    links: [{ rel: 'stylesheet', href: consoleCss }],
  }),
});

function ConsoleLayout() {
  const [intent, setIntent] = useState<ChatIntent>(null);
  const isArchive = useRouterState({
    select: ({ location }) =>
      location.pathname === '/console/reference' ||
      location.pathname.startsWith('/console/reference/'),
  });
  return (
    <div className="console-app" data-surface={isArchive ? 'paper' : 'console'}>
      <a
        tabIndex={0}
        href="#console-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--console-ground)] focus:px-3 focus:py-2"
      >
        Skip to console content
      </a>
      <ChatIntentContext.Provider value={{ intent, setIntent }}>
        <Outlet />
      </ChatIntentContext.Provider>
    </div>
  );
}
