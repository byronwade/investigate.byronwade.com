import { useNavigate } from '@tanstack/react-router';
import { type RefObject, useContext, useRef, useState } from 'react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command';
import { ChatIntentContext, questionLimit } from '#/features/console/chat/chat-intent';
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
  const chat = useContext(ChatIntentContext);
  const [query, setQuery] = useState('');
  const question = query.trim();
  const exactPage = [...agencyCommandDestinations, ...caseTabs].some(
    (item) => item.label.toLowerCase() === question.toLowerCase(),
  );
  const groups = [
    { heading: 'Workspace', prefix: 'workspace', items: agencyCommandDestinations },
    { heading: 'Case pages', prefix: 'case', items: caseTabs },
  ];
  return (
    <CommandDialog
      open
      onOpenChange={onOpenChange}
      title="Command palette"
      description="Open a page or draft a question in case chat."
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (!navigating.current) trigger.current?.focus();
      }}
    >
      <CommandInput
        aria-label="Find a destination"
        placeholder="Ask the case, or jump to a page…"
        value={query}
        onValueChange={setQuery}
        maxLength={questionLimit}
      />
      <CommandList>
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
        {question && chat && !exactPage ? (
          <CommandGroup heading="Assistant" forceMount>
            <CommandItem
              value="draft case question"
              forceMount
              onSelect={() => {
                chat.setIntent({ caseId, question });
                const to = `/console/cases/${caseId}/chat`;
                navigating.current = to !== window.location.pathname;
                void navigate({ to: '/console/cases/$caseId/chat', params: { caseId } });
                onOpenChange(false);
              }}
            >
              Draft in case chat
            </CommandItem>
          </CommandGroup>
        ) : (
          <CommandEmpty>No matching commands.</CommandEmpty>
        )}
      </CommandList>
    </CommandDialog>
  );
}
