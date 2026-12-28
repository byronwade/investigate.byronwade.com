import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight';
import type { WorkspaceSection } from '#/features/console/data/agency-types';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { EmptyState } from '#/features/console/ui/empty-state';
import { SectionHeader } from '#/features/console/ui/section-header';
import { StatusDot } from '#/features/console/ui/status-dot';
import { cn } from '#/lib/utils';

export function WorkspaceSections({
  sections,
  priorityId,
}: {
  sections: WorkspaceSection[];
  priorityId?: string;
}) {
  return (
    <div className="space-y-8">
      {sections.map((section) => (
        <section
          key={section.id}
          className={cn('space-y-3', section.id === priorityId && 'console-panel py-4 sm:py-5')}
        >
          <div className={section.id === priorityId ? 'px-4 sm:px-5' : undefined}>
            <SectionHeader
              title={section.title}
              {...(section.hint ? { hint: section.hint } : {})}
            />
          </div>
          {section.rows.length === 0 ? (
            <EmptyState
              title="Nothing in this queue"
              description="New items will appear here as the office triage and overnight runs complete."
            />
          ) : (
            <ul className={cn('console-list', section.id === priorityId ? 'sm:px-1' : 'sm:-mx-4')}>
              {section.rows.map((row) => {
                const detail = (
                  <>
                    <span className="console-queue-title">
                      {row.tone ? <StatusDot tone={row.tone} /> : null}
                      {row.primary}
                    </span>
                    <span className="console-queue-summary">{row.secondary}</span>
                    {row.meta || row.due ? (
                      <span className="console-queue-detail">
                        {row.meta ? <span>{row.meta}</span> : null}
                        {row.due ? (
                          <span className="font-medium text-foreground">{row.due}</span>
                        ) : null}
                      </span>
                    ) : null}
                  </>
                );
                return (
                  <li key={row.id}>
                    {row.href ? (
                      <ConsoleLink to={row.href} className="console-queue">
                        {detail}
                        <CaretRight aria-hidden="true" className="console-queue-arrow size-4" />
                      </ConsoleLink>
                    ) : (
                      <div className="console-queue">{detail}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
