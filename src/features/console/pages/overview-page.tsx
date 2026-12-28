import { Lock } from '@phosphor-icons/react/dist/csr/Lock';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { Sparkle } from '@phosphor-icons/react/dist/csr/Sparkle';
import type * as React from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { getOverview, listPeople } from '#/features/console/data/getters';
import type { AssistantStep } from '#/features/console/data/types';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { consoleActionClass } from '#/features/console/ui/console-action';
import { ConsolePage } from '#/features/console/ui/console-page';
import { useConsoleToast } from '#/features/console/ui/console-toast';
import { OverviewRailPanel } from '#/features/console/ui/overview-rail-panel';
import { PageHeader } from '#/features/console/ui/page-header';
import { PeopleDirectory } from '#/features/console/ui/people-directory';
import { useReviewQueue } from '#/features/console/ui/review-queue';
import { SectionHeader } from '#/features/console/ui/section-header';
import { StatusDot, type StatusDotTone } from '#/features/console/ui/status-dot';
import { cn } from '#/lib/utils';

function stepTone(state: AssistantStep['state']): StatusDotTone {
  switch (state) {
    case 'done':
      return 'ok';
    case 'denied':
      return 'danger';
    case 'running':
      return 'sensor';
    case 'pending':
      return 'muted';
  }
}

export function OverviewPage({ caseId }: { caseId: string }): React.JSX.Element | null {
  const overview = getOverview(caseId);
  const { push } = useConsoleToast();
  const {
    items: humanOnly,
    remove,
    undoAction,
  } = useReviewQueue(overview?.assistant.humanOnly ?? [], (item) => item.label);

  if (!overview) {
    return null;
  }

  const people = listPeople(caseId);
  const { case: caseRecord, assistant } = overview;
  const runningIndex = assistant.steps.findIndex((step) => step.state === 'running');
  const stepProgress =
    runningIndex >= 0
      ? `Step ${runningIndex + 1} of ${assistant.steps.length}`
      : `${assistant.steps.length} steps`;

  function resolveDecision(id: string, action: 'review' | 'reject') {
    const decision = humanOnly.find((entry) => entry.id === id);
    if (!decision) return;
    remove(decision);
    push(
      action === 'review' ? `Queued review · ${decision.label}` : `Rejected · ${decision.label}`,
      action === 'review' ? 'ok' : 'warn',
    );
  }

  return (
    <ConsolePage loose>
      <PageHeader
        title={caseRecord.title}
        hideTitleOnMobile
        meta={
          <span className="max-w-2xl text-[13px] leading-5 text-[var(--console-muted)]">
            {caseRecord.openedLabel} · {caseRecord.assigneesLabel}
          </span>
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
              <ConsoleLink to={`/console/cases/${caseId}/approvals`}>Request approval</ConsoleLink>
            </Button>
            <Button type="button" size="sm" className={`${consoleActionClass} gap-1.5`} asChild>
              <ConsoleLink to={`/console/cases/${caseId}/leads`}>
                <Plus aria-hidden="true" weight="regular" className="size-4" />
                New lead
              </ConsoleLink>
            </Button>
          </>
        }
      />

      <section aria-labelledby="assistant-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Sparkle
              aria-hidden="true"
              weight="regular"
              className="size-3.5 shrink-0 text-[var(--console-offence)]"
            />
            <h2 id="assistant-heading" className="console-section-title">
              Investigative assistant
            </h2>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={consoleActionClass}
              asChild
            >
              <ConsoleLink to={`/console/cases/${caseId}/chat`}>Ask the case</ConsoleLink>
            </Button>
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--console-muted)]">
            <span>{assistant.durationLabel}</span>
            <span aria-hidden="true" className="text-[var(--console-hairline)]">
              ·
            </span>
            <span>{stepProgress}</span>
            <span aria-hidden="true" className="text-[var(--console-hairline)]">
              ·
            </span>
            <Badge
              variant="outline"
              className="rounded-md border-transparent px-0 font-[family-name:var(--console-font-mono)] text-xs font-normal tracking-normal text-[var(--console-muted)]"
            >
              {assistant.runLabel}
            </Badge>
          </p>
        </div>

        <ol className="space-y-1 rounded-lg bg-secondary p-4 sm:px-5">
          {assistant.steps.map((step) => {
            const isRunning = step.state === 'running';
            return (
              <li
                key={step.id}
                className="flex min-h-7 items-baseline gap-3 py-1 text-[13px] leading-5"
              >
                <StatusDot
                  tone={stepTone(step.state)}
                  label={step.state}
                  className={cn('mt-1', isRunning && 'bg-[var(--console-offence)]')}
                />
                <span
                  className={
                    isRunning
                      ? 'min-w-0 flex-1 font-medium text-[var(--console-ink)]'
                      : 'min-w-0 flex-1 text-[var(--console-body)]'
                  }
                >
                  {step.label}
                </span>
                {step.durationLabel ? (
                  <span
                    className={
                      isRunning
                        ? 'w-[52px] shrink-0 pt-0.5 text-right font-[family-name:var(--console-font-mono)] text-xs text-[var(--console-offence)]'
                        : 'w-[52px] shrink-0 pt-0.5 text-right font-[family-name:var(--console-font-mono)] text-xs text-[var(--console-muted)]'
                    }
                  >
                    {step.durationLabel}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>

        <h3 className="pt-2 text-sm font-medium">Findings</h3>
        <ul className="max-w-[75ch] space-y-5 pt-2">
          {assistant.findings.map((finding) => (
            <li key={finding.id} className="flex gap-2.5">
              <div className="flex w-3.5 shrink-0 justify-center pt-1.5">
                <StatusDot tone="ok" className="size-1.5 bg-[var(--marker)]" label="Finding" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[14px] leading-[21px] text-[var(--console-ink)]">
                  {finding.text}
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  {finding.tags.map((tag) => (
                    <span
                      key={tag}
                      className="font-[family-name:var(--console-font-mono)] text-xs leading-4 text-muted-foreground"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="space-y-2 rounded-lg bg-[color-mix(in_oklab,var(--color-warning)_6%,var(--panel))] p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Lock
              aria-hidden="true"
              weight="regular"
              className="size-3 shrink-0 text-[var(--console-sensor)]"
            />
            <p className="min-w-0 flex-1 text-sm font-medium text-foreground">
              The assistant stops here. These decisions are human-only.
            </p>
            {undoAction}
          </div>
          <ul>
            {humanOnly.length === 0 ? (
              <li className="py-2.5 text-[13px] text-[var(--console-muted)]">
                No human-only decisions waiting.
              </li>
            ) : (
              humanOnly.map((decision) => (
                <li
                  key={decision.id}
                  className="flex flex-col gap-2 py-3 last:pb-0 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="flex min-w-0 flex-1 items-baseline gap-3">
                    <StatusDot tone="warn" label="Needs review" />
                    <span className="min-w-0 flex-1 text-[13px] text-[var(--console-ink)]">
                      {decision.label}
                    </span>
                  </div>
                  <span className="text-[12px] text-[var(--console-muted)] sm:w-24 sm:shrink-0 sm:text-right">
                    {decision.assignee}
                  </span>
                  <div className="console-actions sm:w-auto sm:shrink-0 sm:justify-end">
                    <Button
                      type="button"
                      size="sm"
                      className={consoleActionClass}
                      aria-label={`Review: ${decision.label}`}
                      onClick={() => resolveDecision(decision.id, 'review')}
                    >
                      Review
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={consoleActionClass}
                      aria-label={`Reject: ${decision.label}`}
                      onClick={() => resolveDecision(decision.id, 'reject')}
                    >
                      Reject
                    </Button>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </section>

      <section aria-labelledby="access-compact-heading" className="space-y-3 xl:hidden">
        <SectionHeader title="Techniques & access" titleId="access-compact-heading" />
        <OverviewRailPanel rail={overview.rail} className="p-0" />
      </section>

      <section aria-labelledby="people-preview-heading" className="space-y-2">
        <SectionHeader
          title="People"
          titleId="people-preview-heading"
          action={
            <ConsoleLink
              to={`/console/cases/${caseId}/people`}
              className="text-[12px] text-[var(--console-muted)] underline-offset-4 hover:text-[var(--console-ink)] hover:underline"
            >
              {people.length} linked · open directory
            </ConsoleLink>
          }
        />

        <PeopleDirectory people={people} />
      </section>
    </ConsolePage>
  );
}
