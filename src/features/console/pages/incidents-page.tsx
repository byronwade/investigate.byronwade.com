'use client';

import type * as React from 'react';
import { useState } from 'react';
import { ActionButton } from '#/components/ui/action-button';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { getIncidents } from '#/features/console/data/incidents';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { consoleActionClass } from '#/features/console/ui/console-action';
import { ConsolePage } from '#/features/console/ui/console-page';
import { DetailPanel } from '#/features/console/ui/detail-panel';
import { EmptyState } from '#/features/console/ui/empty-state';
import { FieldMap, MapMarker } from '#/features/console/ui/field-map';
import { PageHeader } from '#/features/console/ui/page-header';
import { SectionHeader } from '#/features/console/ui/section-header';
import { StatusDot } from '#/features/console/ui/status-dot';
import { cn } from '#/lib/utils';

export function IncidentsPage(): React.JSX.Element {
  const model = getIncidents();
  const [selectedId, setSelectedId] = useState(model.selectedId);
  const selected = model.pins.find((pin) => pin.id === selectedId) ?? model.pins[0] ?? null;

  return (
    <ConsolePage>
      <PageHeader
        title={model.title}
        hideTitleOnMobile
        description={model.description}
        meta={model.meta}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <section className="min-w-0 space-y-2" aria-label="Chicago field overlay">
          <div className="h-[clamp(18rem,46vw,35rem)]">
            <FieldMap>
              {model.pins.map((pin, index) => (
                <MapMarker
                  key={pin.id}
                  index={index}
                  selected={selected?.id === pin.id}
                  onSelect={() => setSelectedId(pin.id)}
                  label={pin.label}
                />
              ))}
            </FieldMap>
          </div>
          <p className="text-xs text-muted-foreground">
            Fixture map · pins are mock locations only
          </p>
        </section>
        <div className="space-y-3">
          <SectionHeader title="Mapped incidents" hint={`${model.pins.length} pins`} inlineHint />
          <ul className="console-list">
            {model.pins.map((pin) => {
              const isSelected = selected?.id === pin.id;
              return (
                <li key={pin.id}>
                  <ActionButton
                    type="button"
                    onClick={() => setSelectedId(pin.id)}
                    className={cn(
                      'console-row flex-col! items-stretch! gap-1!',
                      isSelected && 'console-row-active',
                    )}
                    aria-pressed={isSelected}
                  >
                    <div className="flex items-center gap-2">
                      <StatusDot tone={pin.tone} />
                      <span className="text-[13px] font-medium text-[var(--console-ink)]">
                        {pin.label}
                      </span>
                      <span className="ml-auto text-[12px] text-[var(--console-muted)]">
                        {pin.when}
                      </span>
                    </div>
                    <p className="text-[13px] text-[var(--console-body)]">{pin.summary}</p>
                    <p className="console-meta">{pin.coords}</p>
                  </ActionButton>
                  {isSelected && selected.href ? (
                    <div className="px-1 pt-1 pb-3 xl:hidden">
                      <Button type="button" size="sm" className={consoleActionClass} asChild>
                        <ConsoleLink to={selected.href}>Open scene package</ConsoleLink>
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {selected ? (
            <DetailPanel className="hidden xl:block">
              <div className="flex flex-wrap items-center gap-2">
                <StatusDot tone={selected.tone} />
                <h2 className="text-[14px] font-medium text-[var(--console-ink)]">
                  {selected.label}
                </h2>
                <Badge variant="secondary" className="rounded-md">
                  {selected.when}
                </Badge>
              </div>
              <p className="text-[13px] text-[var(--console-body)]">{selected.summary}</p>
              <p className="console-meta">{selected.coords}</p>
              {selected.href ? (
                <Button type="button" size="sm" className={consoleActionClass} asChild>
                  <ConsoleLink to={selected.href}>Open scene package</ConsoleLink>
                </Button>
              ) : (
                <EmptyState
                  title="No scene package"
                  description="This pin has no linked diagram yet."
                />
              )}
            </DetailPanel>
          ) : null}
        </div>
      </div>
    </ConsolePage>
  );
}
