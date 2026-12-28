'use client';

import { Copy } from '@phosphor-icons/react/dist/csr/Copy';
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Scan } from '@phosphor-icons/react/dist/csr/Scan';
import type * as React from 'react';
import { useEffect, useMemo, useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { ScrollArea } from '#/components/ui/scroll-area';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import type {
  EvidenceItemDto,
  OcrDocumentResultDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';

function extractOcrDoc(payload: Record<string, unknown>): OcrDocumentResultDto | null {
  if ('ocr' in payload && payload.ocr && typeof payload.ocr === 'object') {
    return payload.ocr as OcrDocumentResultDto;
  }
  if ('pages' in payload && Array.isArray(payload.pages)) {
    return payload as unknown as OcrDocumentResultDto;
  }
  return null;
}

function extractEntityHints(
  payload: Record<string, unknown>,
): Array<{ kind: string; value: string; pageNumber: number }> {
  const raw = payload.entityHints;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is { kind: string; value: string; pageNumber: number } =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>).kind === 'string' &&
      typeof (item as Record<string, unknown>).value === 'string',
  );
}

export function OcrInspectorArtifact({
  artifact,
  evidence,
  onStatus,
}: {
  artifact: WorkspaceArtifactDto;
  evidence: EvidenceItemDto | undefined;
  onStatus: (msg: string) => void;
}): React.JSX.Element {
  const ocrDoc = useMemo(() => extractOcrDoc(artifact.payloadJson), [artifact.payloadJson]);
  const entityHints = useMemo(
    () => extractEntityHints(artifact.payloadJson),
    [artifact.payloadJson],
  );
  const [pageIdx, setPageIdx] = useState(0);
  const [filter, setFilter] = useState('');
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const artifactIdRef = artifact.id;

  useEffect(() => {
    if (!artifactIdRef) return;
    setPageIdx(0);
    setSelectedWord(null);
  }, [artifactIdRef]);

  useEffect(() => {
    let active = true;
    if (evidence?.mediaKind !== 'image') {
      setPreviewUrl(null);
      return;
    }
    desktopBridge
      .getEvidencePreviewDataUrl(evidence.id)
      .then((url) => {
        if (active) setPreviewUrl(url);
      })
      .catch(() => {
        if (active) setPreviewUrl(null);
      });
    return () => {
      active = false;
    };
  }, [evidence]);

  if (!ocrDoc || ocrDoc.pages.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <Scan aria-hidden="true" weight="duotone" className="size-8 text-[var(--console-muted)]" />
        <p className="text-[13px] font-medium text-[var(--console-ink)]">No OCR pages recorded</p>
        <p className="max-w-xs text-[12px] text-[var(--console-muted)]">
          Ask the assistant to read this file or run local OCR from the Evidence vault.
        </p>
      </div>
    );
  }

  const page = ocrDoc.pages[Math.min(pageIdx, ocrDoc.pages.length - 1)];
  if (!page) return <div className="p-4 text-[13px]">Empty page</div>;

  const query = filter.trim().toLowerCase();
  const matchingLines = page.lines.filter(
    (line) => !query || line.text.toLowerCase().includes(query),
  );
  const allWords = page.lines.flatMap((line) => line.words);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(page.fullText);
      onStatus('Copied OCR text to clipboard');
    } catch {
      onStatus('Clipboard unavailable');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--console-hairline)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="secondary"
            className="rounded-md font-[family-name:var(--console-font-mono)] text-[11px]"
          >
            {page.engine}
          </Badge>
          <span className="console-meta">
            {page.extractionMethod} · {ocrDoc.totalDurationMs} ms · {ocrDoc.wordCount} words
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="console-action gap-1.5"
          onClick={handleCopy}
        >
          <Copy aria-hidden="true" weight="duotone" className="size-3.5" />
          Copy text
        </Button>
      </div>

      {ocrDoc.pages.length > 1 ? (
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--console-hairline)] px-4 py-1.5">
          {ocrDoc.pages.map((p, idx) => (
            <button
              key={p.pageNumber}
              type="button"
              onClick={() => setPageIdx(idx)}
              aria-pressed={idx === pageIdx}
              className="console-filter shrink-0"
            >
              p.{p.pageNumber}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden">
        {allWords.length > 0 ? (
          <div className="border-b border-[var(--console-hairline)] bg-[var(--console-strip)] p-3">
            <div
              className="relative mx-auto max-h-[260px] w-full overflow-hidden rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)]"
              style={{
                aspectRatio:
                  page.width > 0 && page.height > 0 ? `${page.width} / ${page.height}` : '16 / 9',
              }}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={evidence?.originalFilename ?? 'OCR source image'}
                  className="size-full object-contain"
                />
              ) : (
                <div className="flex size-full items-center justify-center text-[11px] text-[var(--console-muted)]">
                  Normalized word bounding-box map ({page.width}×{page.height})
                </div>
              )}
              {allWords.map((w) => {
                const wordKey = `${w.text}-${w.bounds.x.toFixed(4)}-${w.bounds.y.toFixed(4)}-${w.bounds.w.toFixed(4)}-${w.bounds.h.toFixed(4)}`;
                const isMatch = query.length > 0 && w.text.toLowerCase().includes(query);
                const isSel = selectedWord === wordKey;
                return (
                  <button
                    key={wordKey}
                    type="button"
                    tabIndex={-1}
                    title={`${w.text} (${Math.round(w.bounds.x * 100)}%, ${Math.round(w.bounds.y * 100)}%)`}
                    onClick={() => setSelectedWord(wordKey)}
                    className="absolute rounded-[2px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-offence)]"
                    style={{
                      left: `${w.bounds.x * 100}%`,
                      top: `${w.bounds.y * 100}%`,
                      width: `${Math.max(w.bounds.w * 100, 1)}%`,
                      height: `${Math.max(w.bounds.h * 100, 1.5)}%`,
                      borderColor:
                        isMatch || isSel
                          ? 'var(--console-offence)'
                          : 'color-mix(in srgb, var(--console-offence) 50%, transparent)',
                      backgroundColor:
                        isMatch || isSel
                          ? 'color-mix(in srgb, var(--console-offence) 24%, transparent)'
                          : 'color-mix(in srgb, var(--console-offence) 8%, transparent)',
                    }}
                    aria-label={`Word: ${w.text}`}
                  />
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-col">
          <div className="flex items-center gap-2 border-b border-[var(--console-hairline)] px-4 py-2">
            <MagnifyingGlass aria-hidden="true" className="size-3.5 text-[var(--console-muted)]" />
            <Input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Highlight text within page…"
              aria-label="Filter OCR text"
              className="console-field h-8 border-0 px-1 focus-visible:ring-0"
            />
          </div>

          <ScrollArea className="min-h-0 flex-1 px-4 py-3">
            <div className="space-y-4">
              {matchingLines.length > 0 ? (
                <ul className="space-y-1.5 font-[family-name:var(--console-font-mono)] text-[12px] leading-5 text-[var(--console-ink)]">
                  {matchingLines.map((line) => (
                    <li
                      key={`${line.text}-${line.words[0]?.bounds.y ?? 0}-${line.words[0]?.bounds.x ?? 0}`}
                      className="rounded px-1.5 py-0.5 hover:bg-[var(--console-strip)]"
                    >
                      {line.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <pre className="whitespace-pre-wrap font-[family-name:var(--console-font-mono)] text-[12px] leading-5 text-[var(--console-ink)]">
                  {page.fullText || '(No text detected on this page)'}
                </pre>
              )}

              {entityHints.length > 0 ? (
                <div className="space-y-2 border-t border-[var(--console-hairline)] pt-3">
                  <p className="text-[11px] font-semibold tracking-wide text-[var(--console-muted)] uppercase">
                    Deterministic entity hints (reported — verify manually)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {entityHints.slice(0, 24).map((hint) => (
                      <Badge
                        key={`${hint.kind}-${hint.value}-p${hint.pageNumber}`}
                        variant="outline"
                        className="rounded-md font-[family-name:var(--console-font-mono)] text-[11px]"
                      >
                        {hint.kind}: {hint.value}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </ScrollArea>
        </div>
      </div>
    </div>
  );
}
