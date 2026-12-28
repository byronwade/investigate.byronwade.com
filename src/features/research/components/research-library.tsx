import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import type { FindingView } from '#/lib/server/research-view';

export type Finding = FindingView;

function SearchGlyph({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function ResearchLibrary({ items }: { items: Finding[] }) {
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('All');
  const labels = ['All', ...new Set(items.flatMap((item) => item.labels))];
  const words = term
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const results = items.filter((item) => {
    const haystack = [item.title, item.text, item.study, ...item.labels].join(' ').toLowerCase();
    return (
      (filter === 'All' || item.labels.includes(filter)) &&
      words.every((word) => haystack.includes(word))
    );
  });

  return (
    <>
      <search aria-label="Scientific findings" className="space-y-4">
        <div className="relative max-w-xl">
          <SearchGlyph className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="h-11 pl-10"
            aria-label="Search findings"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search by finding, condition or study ID"
          />
        </div>
        <fieldset className="flex flex-wrap gap-2 border-0 p-0">
          <legend className="sr-only">Filter by finding type</legend>
          {labels.map((label) => (
            <Button
              key={label}
              size="sm"
              variant={filter === label ? 'default' : 'outline'}
              aria-pressed={filter === label}
              onClick={() => setFilter(label)}
            >
              {label}
            </Button>
          ))}
        </fieldset>
      </search>
      <output className="mb-4 mt-9 block text-sm text-muted-foreground">
        {results.length} {results.length === 1 ? 'entry' : 'entries'} · Each entry links to its
        supporting report
      </output>
      {results.length === 0 ? (
        <div className="surface p-8 text-center">
          <SearchGlyph className="mx-auto mb-3 size-6 text-muted-foreground" />
          <p className="font-semibold">No matching findings</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {items.length === 0
              ? 'No completed studies have been published yet. Proposed questions appear on the overview and roadmap.'
              : 'Try a different condition, study ID or filter.'}
          </p>
          {items.length > 0 ? (
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => {
                setTerm('');
                setFilter('All');
              }}
            >
              Clear search and filters
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {results.map((item) => (
            <li
              key={`${item.study}-${item.title}`}
              className="grid gap-5 py-7 md:grid-cols-[1fr_14rem] md:gap-12"
            >
              <div>
                <div className="flex flex-wrap gap-2">
                  {item.labels.map((label) => (
                    <Badge
                      key={label}
                      variant={label === 'Negative' ? 'outline' : 'secondary'}
                      className={
                        label === 'Negative'
                          ? 'border-[var(--color-warning)] bg-[var(--color-warning-bg)] text-foreground'
                          : undefined
                      }
                    >
                      {label}
                    </Badge>
                  ))}
                </div>
                <h2 className="mt-3 text-xl font-semibold tracking-tight">
                  <Link className="hover:underline hover:underline-offset-4" to={item.href}>
                    {item.title}
                  </Link>
                </h2>
                <p className="mt-2 max-w-3xl leading-7 text-muted-foreground">{item.text}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm md:flex-col md:items-start md:justify-center">
                <Link className="font-mono text-xs underline underline-offset-4" to={item.href}>
                  {item.study}
                </Link>
                <a
                  className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  href={item.evidence}
                  download
                >
                  Evidence manifest
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
