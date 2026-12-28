import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import type * as React from 'react';

import { Button } from '#/components/ui/button';
import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import { getCommandCenter } from '#/features/console/data/command-center';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { consoleActionClass } from '#/features/console/ui/console-action';
import { ConsolePage } from '#/features/console/ui/console-page';
import { PageHeader } from '#/features/console/ui/page-header';
import { WorkspaceSections } from '#/features/console/ui/workspace-sections';

export function CommandCenterPage(): React.JSX.Element {
  const model = getCommandCenter();

  return (
    <ConsolePage loose>
      <PageHeader
        title={model.greeting}
        meta={
          <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {model.summary.map((part, index) => (
              <li
                key={part}
                className={
                  index === model.summary.length - 1 ? 'text-[var(--color-warning)]' : undefined
                }
              >
                {part}
              </li>
            ))}
          </ul>
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={consoleActionClass}
              asChild
            >
              <ConsoleLink to="/console/intake">My queue</ConsoleLink>
            </Button>
            <Button type="button" size="sm" className={`${consoleActionClass} gap-1.5`} asChild>
              <ConsoleLink to={`/console/cases/${DEFAULT_CASE_ID}/chat`}>
                <Plus aria-hidden="true" weight="regular" className="size-4" />
                Task an assistant
              </ConsoleLink>
            </Button>
          </>
        }
      />
      <WorkspaceSections
        sections={[model.waiting, model.overnight, model.attention]}
        priorityId={model.waiting.id}
      />
    </ConsolePage>
  );
}
