import { type ReactElement, useRef } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu';
import { ConsoleLink } from './console-link';
import { creationDestinations, resolveCaseNavTo } from './nav';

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
        onCloseAutoFocus={(event) => {
          // The case shell can outlive a route change and finish closing after
          // the router has moved focus. Escape should still restore the trigger.
          if (document.activeElement?.id === 'console-main') event.preventDefault();
        }}
        onFocus={(event) => {
          if (!focusFirst.current || event.target !== event.currentTarget || !first.current) return;
          focusFirst.current = false;
          first.current.focus({ preventScroll: true });
        }}
      >
        {creationDestinations.map(({ to, label }, index) => (
          <DropdownMenuItem key={label} asChild>
            <ConsoleLink ref={index === 0 ? first : null} to={resolveCaseNavTo(to, caseId)}>
              {label}
            </ConsoleLink>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
