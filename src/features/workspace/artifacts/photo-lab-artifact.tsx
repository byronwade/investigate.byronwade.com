'use client';

import { ArrowClockwise } from '@phosphor-icons/react/dist/csr/ArrowClockwise';
import { ArrowCounterClockwise } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { FloppyDisk } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import type * as React from 'react';
import { useEffect, useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ScrollArea } from '#/components/ui/scroll-area';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import { DEFAULT_ENHANCEMENT_RECIPE } from '#/lib/shared/harness-display';
import type {
  ChannelMode,
  EnhancementRecipeDto,
  EvidenceItemDto,
  ImageInspectionDto,
  RedactionBoxDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';

function readInspection(
  artifact: WorkspaceArtifactDto,
  evidence: EvidenceItemDto | undefined,
): ImageInspectionDto | null {
  const fromPayload = artifact.payloadJson.inspection as ImageInspectionDto | undefined;
  if (fromPayload && typeof fromPayload.width === 'number') return fromPayload;
  const fromEvidence = evidence?.metadataJson.inspection as ImageInspectionDto | undefined;
  if (fromEvidence && typeof fromEvidence.width === 'number') return fromEvidence;
  return null;
}

export function PhotoLabArtifact({
  artifact,
  evidence,
  onStatus,
}: {
  artifact: WorkspaceArtifactDto;
  evidence: EvidenceItemDto | undefined;
  onStatus: (msg: string) => void;
}): React.JSX.Element {
  const [inspection, setInspection] = useState<ImageInspectionDto | null>(() =>
    readInspection(artifact, evidence),
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [history, setHistory] = useState<EnhancementRecipeDto[]>([DEFAULT_ENHANCEMENT_RECIPE]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [saving, setSaving] = useState(false);

  const recipe = history[historyIdx] ?? DEFAULT_ENHANCEMENT_RECIPE;

  useEffect(() => {
    setInspection(readInspection(artifact, evidence));
    setHistory([DEFAULT_ENHANCEMENT_RECIPE]);
    setHistoryIdx(0);
  }, [artifact, evidence]);

  useEffect(() => {
    let active = true;
    if (!evidence) return;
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

  function pushRecipe(next: EnhancementRecipeDto) {
    const sliced = history.slice(0, historyIdx + 1);
    setHistory([...sliced, next]);
    setHistoryIdx(sliced.length);
  }

  function addCenterRedaction(method: RedactionBoxDto['method']) {
    const offset = (recipe.redactions.length % 4) * 0.06;
    pushRecipe({
      ...recipe,
      redactions: [
        ...recipe.redactions,
        {
          rect: { x: 0.25 + offset, y: 0.25 + offset, w: 0.22, h: 0.16 },
          method,
        },
      ],
    });
  }

  async function saveDerived() {
    if (!evidence) return;
    setSaving(true);
    try {
      const label =
        recipe.redactions.length > 0
          ? `Redacted derivative (${recipe.redactions.length} region)`
          : `Enhanced derivative (EV ${recipe.exposureEv.toFixed(1)})`;
      const derived = await desktopBridge.applyImageEnhancement(evidence.id, label, recipe);
      onStatus(`Saved immutable derivative ${derived.id.slice(0, 8)} — original untouched`);
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Failed to save derivative');
    } finally {
      setSaving(false);
    }
  }

  const cssFilter = `brightness(${(2 ** recipe.exposureEv).toFixed(2)}) contrast(${(1 + recipe.contrast / 100).toFixed(2)})${recipe.grayscale ? ' grayscale(1)' : ''}`;

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck
              aria-hidden="true"
              weight="duotone"
              className="size-4 text-[var(--console-activity)]"
            />
            <span className="text-[12px] font-medium text-[var(--console-ink)]">
              Non-destructive — original sealed in vault
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="console-action"
              aria-label="Undo enhancement"
              disabled={historyIdx === 0}
              onClick={() => setHistoryIdx((i) => Math.max(0, i - 1))}
            >
              <ArrowCounterClockwise aria-hidden="true" className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="console-action"
              aria-label="Redo enhancement"
              disabled={historyIdx >= history.length - 1}
              onClick={() => setHistoryIdx((i) => Math.min(history.length - 1, i + 1))}
            >
              <ArrowClockwise aria-hidden="true" className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              className="console-action gap-1.5"
              disabled={!evidence || saving}
              onClick={saveDerived}
            >
              <FloppyDisk aria-hidden="true" weight="duotone" className="size-3.5" />
              {saving ? 'Saving…' : 'Save derivative'}
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="console-meta">Original (sealed)</p>
            <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)]">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Original evidence"
                  className="size-full object-contain"
                />
              ) : (
                <span className="px-3 text-center text-[11px] text-[var(--console-muted)]">
                  Preview available for imported images in Tauri desktop
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <p className="console-meta">
              Derived preview ({recipe.redactions.length} preview-only redaction — save derivative
              to burn in)
            </p>
            <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)]">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Derived preview"
                  className="size-full object-contain transition-transform"
                  style={{ filter: cssFilter, transform: `rotate(${recipe.rotateDeg}deg)` }}
                />
              ) : (
                <span
                  className="px-3 text-center text-[11px] text-[var(--console-muted)]"
                  style={{ filter: cssFilter }}
                >
                  Non-destructive recipe preview ({recipe.rotateDeg}°)
                </span>
              )}
              {recipe.redactions.map((box, idx) => (
                <div
                  key={`${box.method}-${box.rect.x.toFixed(4)}-${box.rect.y.toFixed(4)}-${box.rect.w.toFixed(4)}-${box.rect.h.toFixed(4)}`}
                  role="img"
                  aria-label={`Redaction box ${idx + 1}`}
                  className="pointer-events-none absolute border border-white/60"
                  style={{
                    left: `${box.rect.x * 100}%`,
                    top: `${box.rect.y * 100}%`,
                    width: `${box.rect.w * 100}%`,
                    height: `${box.rect.h * 100}%`,
                    backgroundColor:
                      box.method === 'solidBlack' ? '#000000' : 'rgba(17,17,17,0.75)',
                    backdropFilter: box.method === 'pixelate' ? 'blur(8px)' : undefined,
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="console-panel console-panel-pad space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[12px] text-[var(--console-body)]">
              <span className="flex justify-between">
                <span>Exposure (EV)</span>
                <span className="console-meta">{recipe.exposureEv.toFixed(1)}</span>
              </span>
              <input
                type="range"
                min={-2}
                max={2}
                step={0.1}
                value={recipe.exposureEv}
                onChange={(e) => pushRecipe({ ...recipe, exposureEv: Number(e.target.value) })}
                className="w-full accent-[var(--console-offence)]"
              />
            </label>
            <label className="space-y-1 text-[12px] text-[var(--console-body)]">
              <span className="flex justify-between">
                <span>Contrast</span>
                <span className="console-meta">{recipe.contrast}</span>
              </span>
              <input
                type="range"
                min={-60}
                max={80}
                step={5}
                value={recipe.contrast}
                onChange={(e) => pushRecipe({ ...recipe, contrast: Number(e.target.value) })}
                className="w-full accent-[var(--console-offence)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(['all', 'red', 'green', 'blue'] as ChannelMode[]).map((ch) => (
              <button
                key={ch}
                type="button"
                aria-pressed={recipe.channel === ch}
                className="console-filter uppercase"
                onClick={() => pushRecipe({ ...recipe, channel: ch })}
              >
                {ch}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={recipe.grayscale}
              className="console-filter"
              onClick={() => pushRecipe({ ...recipe, grayscale: !recipe.grayscale })}
            >
              Grayscale
            </button>
            <button
              type="button"
              className="console-filter"
              onClick={() => pushRecipe({ ...recipe, rotateDeg: (recipe.rotateDeg + 90) % 360 })}
            >
              Rotate 90°
            </button>
            <button
              type="button"
              className="console-filter"
              onClick={() => addCenterRedaction('solidBlack')}
            >
              + Blackout box
            </button>
            <button
              type="button"
              className="console-filter"
              onClick={() => addCenterRedaction('pixelate')}
            >
              + Pixelate box
            </button>
          </div>
        </div>

        {inspection ? (
          <div className="space-y-3">
            <div className="console-metric-strip">
              <div className="console-metric-cell">
                <span className="console-meta">Resolution</span>
                <span className="text-[14px] font-semibold">
                  {inspection.width}×{inspection.height}
                </span>
              </div>
              <div className="console-metric-cell">
                <span className="console-meta">Sharpness</span>
                <span className="text-[14px] font-semibold">
                  {inspection.blurAssessment} ({inspection.sharpnessLaplacianVar.toFixed(0)})
                </span>
              </div>
              <div className="console-metric-cell">
                <span className="console-meta">Luminance</span>
                <span className="text-[14px] font-semibold">
                  {inspection.meanLuminance.toFixed(1)}
                </span>
              </div>
              <div className="console-metric-cell">
                <span className="console-meta">dHash</span>
                <span className="console-meta truncate">{inspection.dhashHex}</span>
              </div>
            </div>

            {inspection.exif.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[12px] font-semibold text-[var(--console-ink)]">
                    EXIF metadata
                  </h3>
                  {inspection.hasGpsMetadata ? (
                    <Badge
                      variant="outline"
                      className="rounded-md text-[11px] text-[var(--console-sensor)]"
                    >
                      GPS present — verify authorization
                    </Badge>
                  ) : null}
                </div>
                <ul className="console-list">
                  {inspection.exif.slice(0, 20).map((entry) => (
                    <li
                      key={`${entry.tag}-${entry.value}`}
                      className="console-row justify-between py-1.5"
                    >
                      <span className="console-meta">{entry.tag}</span>
                      <span className="truncate text-[12px] text-[var(--console-ink)]">
                        {entry.value}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </ScrollArea>
  );
}
