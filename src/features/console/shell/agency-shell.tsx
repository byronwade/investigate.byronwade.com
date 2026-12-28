import { ConsoleShell, type ShellContent } from './console-shell';

export function AgencyShell(props: ShellContent & { crumb: string }) {
  return <ConsoleShell variant="agency" {...props} />;
}
