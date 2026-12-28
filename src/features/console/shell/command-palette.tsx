import { useNavigate } from '@tanstack/react-router';
import { type RefObject, useRef } from 'react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command';
import type { CaseId } from '#/features/console/data/types';
import { agencyCommandDestinations, caseTabs, resolveCaseNavTo } from './nav';

export default function CommandPalette({
  caseId,
  onOpenChange,
  trigger,
}: {
  caseId: CaseId;
  onOpenChange: (open: boolean) => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const navigate = useNavigate();
  const navigating = useRef(false);
  const groups = [
    { heading: 'Workspace', prefix: 'workspace', items: agencyCommandDestinations },
    { heading: 'Case pages', prefix: 'case', items: caseTabs },
  ];
  return (
    <CommandDialog
      open
      onOpenChange={onOpenChange}
      title="Command palette"
      description="Jump to a workspace page or case page"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (!navigating.current) trigger.current?.focus();
      }}
    >
      <CommandInput
        aria-label="Find a destination"
        placeholder="Ask the case, or jump to a page…"
      />
      <CommandList>
        <CommandEmpty>No matching commands.</CommandEmpty>
        {groups.map(({ heading, prefix, items }) => (
          <CommandGroup key={prefix} heading={heading}>
            {items.map((item) => (
              <CommandItem
                key={item.label}
                value={`${prefix} ${item.label}`}
                onSelect={() => {
                  const to = resolveCaseNavTo(item.to, caseId);
                  navigating.current = to !== window.location.pathname;
                  if (navigating.current) void navigate({ to });
                  onOpenChange(false);
                }}
              >
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
