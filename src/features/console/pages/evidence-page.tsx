import { Package } from '@phosphor-icons/react/dist/csr/Package';
import type * as React from 'react';

import { Badge } from '#/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table';
import { listEvidence } from '#/features/console/data/getters';
import type { EvidenceRecord } from '#/features/console/data/types';
import { ConsolePage } from '#/features/console/ui/console-page';
import { EmptyState } from '#/features/console/ui/empty-state';
import { PageHeader } from '#/features/console/ui/page-header';

const CUSTODY_LABEL: Record<EvidenceRecord['custody'], string> = {
  sealed: 'sealed',
  lab: 'lab',
  'checked-out': 'checked-out',
  intake: 'intake',
};

function custodyVariant(
  custody: EvidenceRecord['custody'],
): 'outline' | 'secondary' | 'destructive' {
  switch (custody) {
    case 'sealed':
      return 'secondary';
    case 'lab':
      return 'outline';
    case 'checked-out':
      return 'destructive';
    case 'intake':
      return 'outline';
  }
}

export function EvidencePage({ caseId }: { caseId: string }): React.JSX.Element {
  const items = listEvidence(caseId);

  return (
    <ConsolePage>
      <PageHeader
        title="Evidence"
        meta={
          <span className="inline-flex items-center gap-2 text-[13px] text-[var(--console-muted)]">
            <Package aria-hidden="true" weight="regular" className="size-3.5" />
            {items.length} items
          </span>
        }
      />

      {items.length === 0 ? (
        <EmptyState
          title="No evidence logged"
          description="Intake packets and field captures will appear here once sealed into the case."
        />
      ) : (
        <>
          <ul className="console-list md:hidden">
            {items.map((item) => (
              <li key={item.id} className="console-row flex flex-col gap-2 py-3">
                <p className="text-[13px] font-medium text-[var(--console-ink)]">{item.label}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="console-meta">{item.kind}</span>
                  <Badge
                    variant={custodyVariant(item.custody)}
                    className="rounded-md border-[var(--console-hairline)] font-[family-name:var(--console-font-mono)] text-xs font-normal tracking-normal"
                  >
                    {CUSTODY_LABEL[item.custody]}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead className="text-right">Custody</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="max-w-xl whitespace-normal font-medium text-[var(--console-ink)]">
                      {item.label}
                    </TableCell>
                    <TableCell className="text-[12px] text-[var(--console-muted)]">
                      {item.kind}
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge
                        variant={custodyVariant(item.custody)}
                        className="rounded-md border-[var(--console-hairline)] font-[family-name:var(--console-font-mono)] text-xs font-normal tracking-normal"
                      >
                        {CUSTODY_LABEL[item.custody]}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </ConsolePage>
  );
}
