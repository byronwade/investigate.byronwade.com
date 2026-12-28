import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { createQueryClient } from '#/lib/client/query-client';

export function AppQueryProvider({ children }: { children: ReactNode }) {
  // A Worker isolate can render multiple requests. Never share their query caches.
  const [client] = useState(createQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
