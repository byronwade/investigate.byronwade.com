import { Link } from '@tanstack/react-router';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table';
import type { ComparisonRowView, PanelRowView } from '#/lib/server/research-view';

export function Pairs({ rows }: { rows: PanelRowView[] }) {
  return (
    <Table>
      <TableCaption>
        Verified links recovered per perturbation. The fixture is held out. Δ is in percentage
        points.
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Input</TableHead>
          <TableHead className="text-right">Total links</TableHead>
          <TableHead className="text-right">Structured</TableHead>
          <TableHead className="text-right">Flat</TableHead>
          <TableHead className="text-right">Δ</TableHead>
          <TableHead className="text-right">Exact Δ</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((pair) => (
          <TableRow key={pair.key} className={pair.isFixture ? 'bg-muted/50' : undefined}>
            <TableCell className="font-medium">{pair.label}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{pair.length}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{pair.structured}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{pair.flat}</TableCell>
            <TableCell className="text-right font-mono font-medium">{pair.deltaPoints}</TableCell>
            <TableCell className="text-right font-mono text-xs text-muted-foreground">
              {pair.deltaExact}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function Comparison({ rows }: { rows: ComparisonRowView[] }) {
  return (
    <Table>
      <TableCaption>
        Paired differences in percentage points, with the holdout fixture excluded from the mean.
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Condition</TableHead>
          <TableHead className="text-right">Panel mean</TableHead>
          <TableHead className="text-right">Omit one input</TableHead>
          <TableHead className="text-right">Fixture</TableHead>
          <TableHead className="text-right">Structured wins</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>
              <Link to={row.href} className="font-medium underline underline-offset-4">
                {row.label}
              </Link>
            </TableCell>
            <TableCell className="text-right font-mono">{row.meanPoints}</TableCell>
            <TableCell className="text-right font-mono">{row.looRange}</TableCell>
            <TableCell className="text-right font-mono">{row.fixturePoints}</TableCell>
            <TableCell className="text-right">{row.wins}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function Context({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="divide-y divide-border border-y border-border text-sm">
      {rows.map(([key, value]) => (
        <div key={key} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]">
          <dt className="font-medium">{key}</dt>
          <dd className="min-w-0 break-words leading-6 text-muted-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
