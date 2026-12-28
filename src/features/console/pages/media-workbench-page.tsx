'use client';

import { Pause } from '@phosphor-icons/react/dist/csr/Pause';
import { Play } from '@phosphor-icons/react/dist/csr/Play';
import { SkipBack } from '@phosphor-icons/react/dist/csr/SkipBack';
import { SkipForward } from '@phosphor-icons/react/dist/csr/SkipForward';
import type * as React from 'react';
import { useEffect, useReducer } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ScrollArea } from '#/components/ui/scroll-area';
import type { MediaWorkbenchModel } from '#/features/console/data/agency-types';
import { ConsolePage } from '#/features/console/ui/console-page';
import { useConsoleToast } from '#/features/console/ui/console-toast';
import { PageHeader } from '#/features/console/ui/page-header';
import { SectionHeader } from '#/features/console/ui/section-header';
import { StatusDot } from '#/features/console/ui/status-dot';

const CLIP_SECONDS = 184;

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

type Playback = { position: number; playing: boolean };
type Control = 'tick' | 'toggle' | 'forward' | 'back';

function updatePlayback(state: Playback, action: Control): Playback {
  if (action === 'toggle') {
    return {
      position: state.position === CLIP_SECONDS ? 0 : state.position,
      playing: !state.playing,
    };
  }
  if (action === 'tick' && !state.playing) return state;
  const delta = action === 'tick' ? 1 : action === 'forward' ? 10 : -10;
  const position = Math.min(CLIP_SECONDS, Math.max(0, state.position + delta));
  return { position, playing: state.playing && position < CLIP_SECONDS };
}

function FixturePlayer({ label }: { label: string }) {
  const { push } = useConsoleToast();
  const [{ position, playing }, dispatch] = useReducer(updatePlayback, {
    position: 0,
    playing: false,
  });
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => dispatch('tick'), 1000);
    return () => window.clearInterval(timer);
  }, [playing]);

  return (
    <section
      aria-label="Playback"
      className="overflow-hidden rounded-lg bg-[var(--stage)] text-[var(--stage-ink)]"
    >
      <div className="grid min-h-52 place-content-center gap-3 px-6 py-12 text-center sm:aspect-video">
        <p className="text-base font-medium tracking-tight">{label}</p>
        <p className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-[var(--stage-muted)]">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--stage-pointer)]" />
          {playing
            ? 'Playing'
            : position === CLIP_SECONDS
              ? 'Playback complete'
              : 'Playback paused'}
          <span aria-hidden="true">·</span>Chain of custody locked
        </p>
      </div>
      <progress
        aria-label="Clip position"
        max={CLIP_SECONDS}
        value={position}
        className="block h-1 w-full accent-[var(--stage-pointer)]"
      />
      <div className="flex flex-wrap items-center gap-1 bg-[var(--stage-bar)] px-3 py-3 sm:gap-2 sm:px-5">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-11 rounded-full text-[var(--stage-ink)] hover:bg-[var(--stage)] hover:text-[var(--stage-ink)]"
          aria-label="Skip back"
          onClick={() => {
            dispatch('back');
            push('Skipped back 10s', 'neutral');
          }}
        >
          <SkipBack aria-hidden="true" weight="fill" className="size-4" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="size-11 rounded-full bg-[var(--stage-ink)] text-[var(--stage)] hover:bg-[var(--stage-muted)]"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => {
            dispatch('toggle');
            push(playing ? 'Playback paused' : 'Playback started', 'neutral');
          }}
        >
          {playing ? (
            <Pause aria-hidden="true" weight="fill" className="size-4" />
          ) : (
            <Play aria-hidden="true" weight="fill" className="size-4" />
          )}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-11 rounded-full text-[var(--stage-ink)] hover:bg-[var(--stage)] hover:text-[var(--stage-ink)]"
          aria-label="Skip forward"
          onClick={() => {
            dispatch('forward');
            push('Skipped forward 10s', 'neutral');
          }}
        >
          <SkipForward aria-hidden="true" weight="fill" className="size-4" />
        </Button>
        <div className="ml-auto font-mono text-xs text-[var(--stage-muted)]">
          {formatTime(position)} / {formatTime(CLIP_SECONDS)}
        </div>
      </div>
    </section>
  );
}

export function MediaWorkbenchPage({ model }: { model: MediaWorkbenchModel }): React.JSX.Element {
  return (
    <ConsolePage>
      <PageHeader
        title={model.title}
        description={model.description}
        hideTitleOnMobile
        meta={
          <span className="inline-flex items-center gap-2">
            <StatusDot tone="muted" />
            {model.statusLabel}
          </span>
        }
        actions={
          <Badge variant="secondary" className="rounded-md console-meta !text-xs">
            Fixture preview
          </Badge>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-4">
          <FixturePlayer key={model.slug} label={model.assetLabel} />
          <section className="space-y-2">
            <SectionHeader title="Tracks & markers" />
            <ul className="console-list">
              {model.tracks.map((track) => (
                <li key={track.id} className="console-row">
                  <span className="console-meta shrink-0 sm:w-28">{track.label}</span>
                  <span className="text-[13px] text-[var(--console-ink)]">{track.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="console-panel flex max-h-[420px] flex-col self-start overflow-hidden w-full">
          <div className="space-y-1 px-4 py-5">
            <h2 className="text-sm font-medium">Session notes</h2>
            <p className="text-xs text-[var(--console-muted)]">
              Audited annotations for this asset
            </p>
          </div>

          <ScrollArea className="min-h-0 px-4 pb-5">
            <ul className="space-y-3 pr-2">
              {model.notes.map((note) => (
                <li key={note.id} className="space-y-1">
                  <p className="console-meta">{note.at}</p>
                  <p className="text-[13px] text-[var(--console-ink)]">{note.text}</p>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </aside>
      </div>
    </ConsolePage>
  );
}
