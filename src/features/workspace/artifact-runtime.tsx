'use client';

import { Columns } from '@phosphor-icons/react/dist/csr/Columns';
import { CornersIn } from '@phosphor-icons/react/dist/csr/CornersIn';
import { CornersOut } from '@phosphor-icons/react/dist/csr/CornersOut';
import { NotePencil } from '@phosphor-icons/react/dist/csr/NotePencil';
import { X } from '@phosphor-icons/react/dist/csr/X';
import type * as React from 'react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import type {
  ArtifactAnnotationDto,
  EvidenceItemDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';

import { CustodyVaultArtifact } from './artifacts/custody-vault-artifact';
import { ExternalResearchArtifact } from './artifacts/external-research-artifact';
import { MediaProbeArtifact, SearchResultsArtifact } from './artifacts/media-probe-artifact';
import { OcrInspectorArtifact } from './artifacts/ocr-inspector-artifact';
import { PhotoLabArtifact } from './artifacts/photo-lab-artifact';

export function ArtifactRuntime({
  caseId,
  artifacts,
  activeId,
  evidenceMap,
  fullscreen,
  onSelect,
  onClose,
  onToggleFullscreen,
  onOpenEvidence,
  onStatus,
}: {
  caseId: string;
  artifacts: WorkspaceArtifactDto[];
  activeId: string | null;
  evidenceMap: Map<string, EvidenceItemDto>;
  fullscreen: boolean;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onToggleFullscreen: () => void;
  onOpenEvidence: (evidenceId: string) => void;
  onStatus: (msg: string) => void;
}): React.JSX.Element {
  const active = artifacts.find((a) => a.id === activeId) ?? artifacts[0] ?? null;
  const [annotationsOpen, setAnnotationsOpen] = useState(false);
  const [annotations, setAnnotations] = useState<ArtifactAnnotationDto[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const activeArtifactIdRef = useRef<string | null>(active?.id ?? null);
  activeArtifactIdRef.current = active?.id ?? null;

  useEffect(() => {
    let alive = true;
    setNoteInput('');
    setAnnotations([]);
    if (!active) {
      return;
    }
    desktopBridge
      .listArtifactAnnotations(active.id)
      .then((list) => {
        if (alive) setAnnotations(list);
      })
      .catch(() => {
        if (alive) setAnnotations([]);
      });
    return () => {
      alive = false;
    };
  }, [active]);

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!active || !noteInput.trim()) return;
    const targetArtifactId = active.id;
    try {
      const saved = await desktopBridge.saveArtifactAnnotation({
        artifactId: targetArtifactId,
        caseId,
        note: noteInput.trim(),
        bounds: null,
      });
      if (activeArtifactIdRef.current !== targetArtifactId) return;
      setAnnotations((curr) => [...curr, saved]);
      setNoteInput('');
      onStatus('Annotation saved');
    } catch (err) {
      if (activeArtifactIdRef.current !== targetArtifactId) return;
      onStatus(err instanceof Error ? err.message : 'Failed to save annotation');
    }
  }

  return (
    <section
      aria-label="Dynamic artifact runtime"
      className="flex h-full min-h-0 flex-col bg-[var(--console-ground)]"
    >
      <div className="flex h-[var(--console-topbar-height)] shrink-0 items-center gap-1 border-b border-[var(--console-hairline)] px-2">
        <div
          role="tablist"
          aria-label="Open artifacts"
          className="console-h-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          {artifacts.map((art) => {
            const isActive = active?.id === art.id;
            return (
              <button
                key={art.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelect(art.id)}
                className="max-w-[180px] shrink-0 truncate rounded-md border px-2.5 py-1 text-[12px] font-medium text-[var(--console-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-ink)]"
                style={{
                  borderColor: isActive ? 'var(--console-ink)' : 'var(--console-hairline)',
                  backgroundColor: isActive ? 'var(--console-row-active)' : 'transparent',
                }}
              >
                {art.title}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {active ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Close ${active.title}`}
              onClick={() => onClose(active.id)}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Toggle artifact annotations"
            aria-pressed={annotationsOpen}
            disabled={!active}
            onClick={() => setAnnotationsOpen((v) => !v)}
          >
            <NotePencil aria-hidden="true" weight="duotone" className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={fullscreen ? 'Exit fullscreen artifact' : 'Fullscreen artifact'}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? (
              <CornersIn aria-hidden="true" className="size-4" />
            ) : (
              <CornersOut aria-hidden="true" className="size-4" />
            )}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {!active ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <Columns
              aria-hidden="true"
              weight="duotone"
              className="size-8 text-[var(--console-muted)]"
            />
            <p className="text-[13px] font-medium text-[var(--console-ink)]">
              No active artifact tab
            </p>
            <p className="max-w-xs text-[12px] text-[var(--console-muted)]">
              Contextual OCR inspectors, Photo Labs, custody vaults, and media probes open here
              automatically when the harness runs.
            </p>
          </div>
        ) : active.kind === 'ocrInspector' ? (
          <OcrInspectorArtifact
            artifact={active}
            evidence={active.evidenceId ? evidenceMap.get(active.evidenceId) : undefined}
            onStatus={onStatus}
          />
        ) : active.kind === 'photoLab' ? (
          <PhotoLabArtifact
            artifact={active}
            evidence={active.evidenceId ? evidenceMap.get(active.evidenceId) : undefined}
            onStatus={onStatus}
          />
        ) : active.kind === 'custodyVault' ? (
          <CustodyVaultArtifact caseId={caseId} artifact={active} onStatus={onStatus} />
        ) : active.kind === 'mediaProbe' ? (
          <MediaProbeArtifact key={active.id} caseId={caseId} artifact={active} />
        ) : active.kind === 'externalResearch' ? (
          <ExternalResearchArtifact artifact={active} />
        ) : (
          <SearchResultsArtifact artifact={active} onSelectEvidence={onOpenEvidence} />
        )}
      </div>

      {annotationsOpen && active ? (
        <div className="border-t border-[var(--console-hairline)] bg-[var(--console-strip)] p-3">
          <p className="mb-2 console-meta">Persistent annotations ({annotations.length})</p>
          {annotations.length > 0 ? (
            <ul className="mb-2 max-h-24 space-y-1 overflow-y-auto text-[12px] text-[var(--console-ink)]">
              {annotations.map((ann) => (
                <li key={ann.id} className="rounded bg-[var(--console-ground)] px-2 py-1">
                  <span className="console-meta mr-2">{ann.author}</span>
                  {ann.note}
                </li>
              ))}
            </ul>
          ) : null}
          <form onSubmit={addNote} className="flex gap-2">
            <Input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Add investigator note to this artifact…"
              aria-label="Artifact annotation"
              className="console-field h-8 flex-1"
            />
            <Button type="submit" size="sm" className="console-action">
              Save
            </Button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
