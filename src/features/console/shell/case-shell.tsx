import type { CaseRecord } from '#/features/console/data/types';
import { ConsoleShell, type ShellContent } from './console-shell';

export function CaseShell(props: ShellContent & { caseRecord: CaseRecord }) {
  return <ConsoleShell variant="case" {...props} />;
}
