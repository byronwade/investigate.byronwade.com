import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import type { BadgeItem } from '#/lib/server/research-view';
import { getPublicEnv } from '#/lib/shared/env';
import { cn } from '#/lib/utils';

export function researchHead(slug: string, title: string, description: string) {
  const { VITE_APP_NAME, VITE_APP_URL } = getPublicEnv();
  const canonical = `${VITE_APP_URL.replace(/\/$/, '')}/research${slug}`;
  return {
    meta: [
      { title: `${title} · ${VITE_APP_NAME} research` },
      { name: 'description', content: description },
      { property: 'og:title', content: `${title} · ${VITE_APP_NAME} research` },
      { property: 'og:description', content: description },
      { property: 'og:url', content: canonical },
    ],
    links: [{ rel: 'canonical', href: canonical }],
  };
}

export function Heading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="max-w-3xl pb-9 pt-12 sm:pb-12 sm:pt-16">
      <h1 className="font-display text-balance text-4xl font-semibold leading-[var(--leading-tight)] tracking-tight sm:text-5xl">
        {title}
      </h1>
      <p className="mt-4 text-pretty text-lg leading-[var(--leading-relaxed)] text-muted-foreground">
        {children}
      </p>
    </div>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 space-y-5 border-t border-border py-9">
      <h2 className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export function ResearchCallout({
  title,
  tone = 'note',
  className,
  children,
}: {
  title: string;
  tone?: 'note' | 'warning';
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'warning' ? 'alert' : 'note'}
      className={cn(
        'rounded-lg border p-5',
        tone === 'warning'
          ? 'border-[var(--color-warning)] bg-[var(--color-warning-bg)] text-foreground'
          : 'border-border bg-card text-foreground',
        className,
      )}
    >
      <p className="font-semibold">{title}</p>
      <div className="mt-1 text-sm leading-6 text-muted-foreground">{children}</div>
    </div>
  );
}

export function ReviewBadges({ badges }: { badges: BadgeItem[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {badges.map((badge) => (
        <Badge
          key={badge.label}
          variant={badge.tone === 'secondary' ? 'secondary' : 'outline'}
          className={
            badge.tone === 'warning'
              ? 'border-[var(--color-warning)] bg-[var(--color-warning-bg)] text-foreground'
              : undefined
          }
        >
          {badge.label}
        </Badge>
      ))}
    </div>
  );
}

export function ManifestLink({ href }: { href: string }) {
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={href} download>
        <svg className="size-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 2.5v7.25m0 0 3-3m-3 3-3-3M2.5 11.75v1a.75.75 0 0 0 .75.75h9.5a.75.75 0 0 0 .75-.75v-1"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Download manifest
      </a>
    </Button>
  );
}

export function ReadLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      className="inline-flex items-center gap-1.5 text-sm font-medium underline decoration-border underline-offset-4 hover:decoration-primary"
      to={href}
    >
      {children}
      <span aria-hidden="true">↗</span>
    </Link>
  );
}
