'use client';

import type * as React from 'react';
import { useState } from 'react';
import { ActionButton } from '#/components/ui/action-button';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { getIntelligence } from '#/features/console/data/agency-getters';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { consoleActionClass } from '#/features/console/ui/console-action';
import { ConsolePage } from '#/features/console/ui/console-page';
import { DetailPanel } from '#/features/console/ui/detail-panel';
import { EmptyState } from '#/features/console/ui/empty-state';
import { PageHeader } from '#/features/console/ui/page-header';
import { StatusDot } from '#/features/console/ui/status-dot';
import { TregResearchPanel } from '#/features/console/ui/treg-research-panel';
import type {
  TregConnectorStatus,
  TregResearchRequest,
  TregResearchResponse,
} from '#/lib/shared/treg-research';
import { cn } from '#/lib/utils';

export function IntelligencePage({
  tregStatus,
  onRunResearch,
}: {
  tregStatus?: TregConnectorStatus | undefined;
  onRunResearch?: ((req: TregResearchRequest) => Promise<TregResearchResponse>) | undefined;
} = {}): React.JSX.Element {
  const model = getIntelligence();
  const [selectedId, setSelectedId] = useState(model.selectedId);
  const selected =
    model.packages.find((item) => item.id === selectedId) ?? model.packages[0] ?? null;

  return (
    <ConsolePage>
      <PageHeader
        title={model.title}
        hideTitleOnMobile
        description={model.description}
        meta={model.meta}
        actions={
          <Button type="button" size="sm" className={consoleActionClass} asChild>
            <ConsoleLink to="/console/oversight">View audit blocks</ConsoleLink>
          </Button>
        }
      />

      {model.packages.length === 0 ? (
        <EmptyState
          title="No intelligence packages"
          description="Link charts and source packages appear here when squads publish them."
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <ul className="console-list">
            {model.packages.map((item) => {
              const isSelected = selected?.id === item.id;
              return (
                <li key={item.id}>
                  <ActionButton
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      'console-row sm:flex-col sm:items-stretch sm:gap-2',
                      isSelected && 'console-row-active',
                    )}
                    aria-pressed={isSelected}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <StatusDot tone={item.tone} />
                      <span className="text-sm font-medium text-[var(--console-ink)]">
                        {item.title}
                      </span>
                      <span className="ml-auto shrink-0 text-[12px] text-[var(--console-muted)]">
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[13px] leading-5 text-[var(--console-body)]">
                      {item.summary}
                    </p>
                  </ActionButton>
                  {isSelected ? (
                    <div className="space-y-3 rounded-md bg-secondary p-4 xl:hidden">
                      <div className="flex flex-wrap gap-2">
                        <Badge variant="secondary" className="rounded-md">
                          {item.lane}
                        </Badge>
                        <Badge variant="outline" className="rounded-md">
                          {item.status}
                        </Badge>
                      </div>
                      <ul className="space-y-1">
                        {item.entities.map((entity) => (
                          <li key={entity} className="text-[13px] text-[var(--console-ink)]">
                            {entity}
                          </li>
                        ))}
                      </ul>
                      {item.href ? (
                        <Button type="button" size="sm" className={consoleActionClass} asChild>
                          <ConsoleLink to={item.href}>Open analysis board</ConsoleLink>
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <DetailPanel className="hidden xl:block">
            {selected ? (
              <>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusDot tone={selected.tone} />
                    <h2 className="text-[14px] font-medium text-[var(--console-ink)]">
                      {selected.title}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="secondary" className="rounded-md">
                      {selected.lane}
                    </Badge>
                    <Badge variant="outline" className="rounded-md">
                      {selected.status}
                    </Badge>
                  </div>
                </div>
                <p className="text-[13px] leading-5 text-[var(--console-body)]">
                  {selected.summary}
                </p>
                <div className="space-y-2">
                  <h3 className="text-xs font-medium tracking-wide text-[var(--console-muted)] uppercase">
                    Entities
                  </h3>
                  <ul className="space-y-1.5">
                    {selected.entities.map((entity) => (
                      <li key={entity} className="text-[13px] text-[var(--console-ink)]">
                        {entity}
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="text-[12px] leading-5 text-[var(--console-muted)]">
                  {selected.accessNote}
                </p>
                {selected.href ? (
                  <Button type="button" size="sm" className={consoleActionClass} asChild>
                    <ConsoleLink to={selected.href}>Open analysis board</ConsoleLink>
                  </Button>
                ) : null}
              </>
            ) : (
              <EmptyState
                title="Select a package"
                description="Choose a package to review entities and access boundaries."
              />
            )}
          </DetailPanel>
        </div>
      )}

      <TregResearchPanel
        surface="console-intelligence"
        defaultOperation="companyAutocompleteFree"
        allowedOperations={[
          'companyAutocompleteFree',
          'peopleSearch',
          'peopleEnrich',
          'identityResolve',
          'emailVerify',
          'companyEnrich',
          'domainWhois',
          'webSearch',
        ]}
        status={tregStatus}
        onRunResearch={onRunResearch}
        title="External OSINT workbench (treg)"
      />
    </ConsolePage>
  );
}
