import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '#/styles.css';
import '#/features/console/styles/console.css';

import { WorkspaceShell } from '#/features/workspace/workspace-shell';
import { AppQueryProvider } from '#/integrations/tanstack-query/root-provider';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <AppQueryProvider>
        <WorkspaceShell />
      </AppQueryProvider>
    </StrictMode>,
  );
}
