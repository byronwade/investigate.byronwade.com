import { type ReactElement, useRef } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu';
import { ConsoleLink } from './console-link';

export default function NewMenu({
  caseId,
  children,
  keyboard,
}: {
  caseId: string;
  children: ReactElement;
  keyboard: boolean;
}) {
  const first = useRef<HTMLAnchorElement>(null);
  // The lazy module missed the original keydown. After this entry, Radix tracks input itself.
  const focusFirst = useRef(keyboard);
  return (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-44"
        onFocus={(event) => {
          if (!focusFirst.current || event.target !== event.currentTarget || !first.current) return;
          focusFirst.current = false;
          first.current.focus({ preventScroll: true });
        }}
      >
        <DropdownMenuItem asChild>
          <ConsoleLink ref={first} to={`/console/cases/${caseId}/leads`}>
            New lead
          </ConsoleLink>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <ConsoleLink to={`/console/cases/${caseId}/evidence`}>New evidence</ConsoleLink>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <ConsoleLink to={`/console/cases/${caseId}/interview`}>New interview</ConsoleLink>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
