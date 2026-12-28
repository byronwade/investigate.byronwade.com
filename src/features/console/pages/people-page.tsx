import { Users } from '@phosphor-icons/react/dist/csr/Users';
import type * as React from 'react';

import { listPeople } from '#/features/console/data/getters';
import { ConsolePage } from '#/features/console/ui/console-page';
import { PageHeader } from '#/features/console/ui/page-header';
import { PeopleDirectory } from '#/features/console/ui/people-directory';
import { TregResearchPanel } from '#/features/console/ui/treg-research-panel';
import type {
  TregConnectorStatus,
  TregResearchRequest,
  TregResearchResponse,
} from '#/lib/shared/treg-research';

export function PeoplePage({
  caseId,
  tregStatus,
  onRunResearch,
}: {
  caseId: string;
  tregStatus?: TregConnectorStatus | undefined;
  onRunResearch?: ((req: TregResearchRequest) => Promise<TregResearchResponse>) | undefined;
}): React.JSX.Element {
  const people = listPeople(caseId);

  return (
    <ConsolePage>
      <PageHeader
        title="People"
        meta={
          <span className="inline-flex items-center gap-2 text-[13px] text-[var(--console-muted)]">
            <Users aria-hidden="true" weight="regular" className="size-3.5" />
            {people.length} linked
          </span>
        }
      />

      <PeopleDirectory people={people} />

      <TregResearchPanel
        surface="console-people"
        caseId={caseId}
        allowedOperations={['peopleSearch', 'peopleEnrich', 'identityResolve', 'emailVerify']}
        status={tregStatus}
        onRunResearch={onRunResearch}
        title="External people research (treg)"
      />
    </ConsolePage>
  );
}
