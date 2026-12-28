import { CaretLeft } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight';
import { Kanban } from '@phosphor-icons/react/dist/csr/Kanban';
import type * as React from 'react';

import { listLeads } from '#/features/console/data/getters';
import type { LeadRecord } from '#/features/console/data/types';
import { ConsolePage } from '#/features/console/ui/console-page';
import { PageHeader } from '#/features/console/ui/page-header';
import { SectionHeader } from '#/features/console/ui/section-header';

const COLUMNS: { id: LeadRecord['column']; label: string }[] = [
  { id: 'triage', label: 'Triage' },
  { id: 'active', label: 'Active' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'done', label: 'Done' },
];

export function LeadsPage({ caseId }: { caseId: string }): React.JSX.Element {
  const leads = listLeads(caseId);

  return (
    <ConsolePage>
      <PageHeader
        title="Leads"
        meta={
          <span className="inline-flex items-center gap-2 text-[13px] text-[var(--console-muted)]">
            <Kanban aria-hidden="true" weight="regular" className="size-3.5" />
            {leads.length} leads
          </span>
        }
      />

      <section
        aria-label="Leads by status"
        className="console-h-scroll -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 md:mx-0 md:grid md:snap-none md:grid-cols-2 md:overflow-visible md:px-0 xl:grid-cols-4"
      >
        {COLUMNS.map((column, index) => {
          const previous = COLUMNS[index - 1];
          const next = COLUMNS[index + 1];
          const columnLeads = leads.filter((lead) => lead.column === column.id);
          return (
            <section
              key={column.id}
              id={`column-${column.id}`}
              tabIndex={-1}
              aria-labelledby={`leads-${column.id}`}
              className="w-[78%] shrink-0 snap-start space-y-2 md:w-auto md:min-w-0"
            >
              <SectionHeader
                title={column.label}
                titleId={`leads-${column.id}`}
                hint={`${columnLeads.length}`}
                inlineHint
                action={
                  <div className="flex md:hidden">
                    {previous ? (
                      <a
                        tabIndex={0}
                        href={`#column-${previous.id}`}
                        className="icon-action"
                        aria-label={`Previous column, ${previous.label}`}
                      >
                        <CaretLeft aria-hidden="true" />
                      </a>
                    ) : null}
                    {next ? (
                      <a
                        tabIndex={0}
                        href={`#column-${next.id}`}
                        className="icon-action"
                        aria-label={`Next column, ${next.label}`}
                      >
                        <CaretRight aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                }
              />
              <ul className="console-list rounded-lg border border-[var(--console-hairline)] px-2 md:rounded-none md:border-0 md:px-0">
                {columnLeads.length === 0 ? (
                  <li className="console-row text-[12px] text-[var(--console-muted)]">Empty</li>
                ) : (
                  columnLeads.map((lead) => (
                    <li key={lead.id} className="console-row !items-start">
                      <div className="min-w-0 space-y-1">
                        <p className="text-[13px] leading-5 text-[var(--console-ink)]">
                          {lead.title}
                        </p>
                        <p className="text-[12px] text-[var(--console-muted)]">{lead.owner}</p>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </section>
          );
        })}
      </section>
    </ConsolePage>
  );
}
