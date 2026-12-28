import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table';
import type { PersonRecord } from '#/features/console/data/types';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { EmptyState } from '#/features/console/ui/empty-state';
import { StatusDot, type StatusDotTone } from '#/features/console/ui/status-dot';

const ROLE_LABEL: Record<PersonRecord['role'], string> = {
  subject: 'subject',
  witness: 'witness',
  poi: 'person of interest',
  other: 'other',
};

function roleTone(role: PersonRecord['role']): StatusDotTone {
  switch (role) {
    case 'subject':
      return 'danger';
    case 'poi':
      return 'warn';
    case 'witness':
      return 'muted';
    case 'other':
      return 'ok';
  }
}

export function PeopleDirectory({ people }: { people: PersonRecord[] }) {
  return people.length === 0 ? (
    <EmptyState
      title="No people linked"
      description="Subjects, witnesses, and persons of interest will appear as they are attached to the case."
    />
  ) : (
    <>
      <ul className="console-list md:hidden">
        {people.map((person) => (
          <li key={person.id}>
            <ConsoleLink
              to={`/console/cases/${person.caseId}/people/${person.id}`}
              className="console-row block py-4"
            >
              <div className="flex flex-col gap-2">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium">{person.name}</p>
                  <p className="text-sm leading-5 text-[var(--body)]">{person.notes}</p>
                </div>
                <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <StatusDot tone={roleTone(person.role)} />
                  {ROLE_LABEL[person.role]}
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {person.contradictionCount > 0
                  ? `${person.contradictionCount} contradictory`
                  : 'No contradictions'}
              </p>
            </ConsoleLink>
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead className="text-right">Contradictions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.map((person) => (
              <TableRow key={person.id}>
                <TableCell className="font-medium text-[var(--console-ink)]">
                  <ConsoleLink
                    to={`/console/cases/${person.caseId}/people/${person.id}`}
                    className="inline-block py-1.5 underline-offset-4 hover:text-[var(--pointer)] hover:underline"
                  >
                    {person.name}
                  </ConsoleLink>
                </TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-2 text-[12px] text-[var(--console-muted)]">
                    <StatusDot tone={roleTone(person.role)} />
                    {ROLE_LABEL[person.role]}
                  </span>
                </TableCell>
                <TableCell className="max-w-md whitespace-normal text-[var(--console-ink)]">
                  {person.notes}
                </TableCell>
                <TableCell className="text-right text-xs text-[var(--console-sensor)]">
                  {person.contradictionCount > 0
                    ? `${person.contradictionCount} contradictory`
                    : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
