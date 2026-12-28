'use client';

import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import type * as React from 'react';
import { useEffect, useState } from 'react';

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import type { SearchHitDto } from '#/lib/shared/harness-types';

export function CommandSearchDialog({
  open,
  caseId,
  onOpenChange,
  onSelectHit,
  onQuickAction,
}: {
  open: boolean;
  caseId: string;
  onOpenChange: (open: boolean) => void;
  onSelectHit: (hit: SearchHitDto) => void;
  onQuickAction: (action: 'new-chat' | 'import' | 'verify' | 'connections') => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHitDto[]>([]);
  const [latencyUs, setLatencyUs] = useState<number | null>(null);
  const [denseTruncated, setDenseTruncated] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    desktopBridge
      .searchCaseIndex(caseId, query, 15)
      .then((res) => {
        if (!active) return;
        setHits(res.hits);
        setLatencyUs(res.latencyUs);
        setDenseTruncated(Boolean(res.denseTruncated));
      })
      .catch(() => {
        if (active) {
          setHits([]);
          setDenseTruncated(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, caseId, query]);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search case OCR, documents, manifests (Tantivy)…"
      />
      <CommandList>
        {denseTruncated ? (
          <p role="status" className="px-3 py-1.5 text-[11px] text-[var(--console-sensor)]">
            Semantic scan capped — results may be partial.
          </p>
        ) : null}
        <CommandEmpty>No matching evidence passages.</CommandEmpty>
        {hits.length > 0 ? (
          <CommandGroup
            heading={`Indexed matches (${latencyUs !== null ? `${latencyUs} µs` : 'ready'})`}
          >
            {hits.map((hit) => (
              <CommandItem
                key={hit.docId}
                value={`${hit.title} ${hit.snippet}`}
                onSelect={() => {
                  onSelectHit(hit);
                  onOpenChange(false);
                }}
              >
                <MagnifyingGlass aria-hidden="true" className="mr-2 size-3.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">
                    {hit.title} · p.{hit.pageNumber}
                  </p>
                  <p className="truncate text-[11px] text-[var(--console-muted)]">{hit.snippet}</p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}

        <CommandGroup heading="Quick actions">
          <CommandItem
            onSelect={() => {
              onQuickAction('new-chat');
              onOpenChange(false);
            }}
          >
            New investigation chat
          </CommandItem>
          <CommandItem
            onSelect={() => {
              onQuickAction('import');
              onOpenChange(false);
            }}
          >
            Import authorized evidence into vault
          </CommandItem>
          <CommandItem
            onSelect={() => {
              onQuickAction('verify');
              onOpenChange(false);
            }}
          >
            Verify BLAKE3 / SHA-256 integrity
          </CommandItem>
          <CommandItem
            onSelect={() => {
              onQuickAction('connections');
              onOpenChange(false);
            }}
          >
            Inspect OCR & AI engine connections
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
