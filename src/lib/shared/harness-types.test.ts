import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ENHANCEMENT_RECIPE,
  epistemicLabel,
  formatBytes,
  shortHash,
} from './harness-display';
import {
  aiProviderConfigSchema,
  enhancementRecipeSchema,
  evidenceItemSchema,
  normRectSchema,
} from './harness-types';

describe('harness-types', () => {
  it('formats byte sizes across units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MiB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.00 GiB');
  });

  it('truncates long hashes with ellipsis', () => {
    expect(shortHash('abcdef1234567890', 8)).toBe('abcdef12…');
    expect(shortHash('short', 12)).toBe('short');
  });

  it('maps every epistemic status to readable labels', () => {
    expect(epistemicLabel('verified')).toBe('Verified');
    expect(epistemicLabel('corroborated')).toBe('Corroborated');
    expect(epistemicLabel('reported')).toBe('Reported');
    expect(epistemicLabel('inferred')).toBe('Inferred');
    expect(epistemicLabel('conflicting')).toBe('Conflicting');
    expect(epistemicLabel('unknown')).toBe('Unknown');
  });

  it('validates normalized rectangles and rejects out-of-range bounds', () => {
    expect(normRectSchema.safeParse({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }).success).toBe(true);
    expect(normRectSchema.safeParse({ x: -0.1, y: 0, w: 0.5, h: 0.5 }).success).toBe(false);
    expect(normRectSchema.safeParse({ x: 0, y: 0, w: 1.5, h: 0.5 }).success).toBe(false);
  });

  it('validates default enhancement recipe', () => {
    const parsed = enhancementRecipeSchema.safeParse(DEFAULT_ENHANCEMENT_RECIPE);
    expect(parsed.success).toBe(true);
  });

  it('validates AI provider config and evidence item records', () => {
    expect(
      aiProviderConfigSchema.safeParse({
        providerKind: 'deterministicLocal',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'deterministic-rust-v1',
        allowExternalForNonRestricted: false,
        hasApiKey: false,
      }).success,
    ).toBe(true);

    expect(
      evidenceItemSchema.safeParse({
        id: 'ev-1',
        caseId: 'case-1',
        originalFilename: 'photo.png',
        mimeType: 'image/png',
        byteSize: 1024,
        blake3Hex: 'a'.repeat(64),
        sha256Hex: 'b'.repeat(64),
        vaultRelPath: 'originals/aa/hash',
        mediaKind: 'image',
        sensitivity: 'confidential',
        custodyState: 'sealed',
        collectedAt: '2026-12-27T00:00:00.000Z',
        collectedBy: 'det-1',
        sourceAttribution: 'unit test',
        metadataJson: {},
        perceptualHash: null,
        ocrStatus: 'completed',
        isSyntheticDemo: true,
        createdAt: '2026-12-27T00:00:00.000Z',
      }).success,
    ).toBe(true);
  });
});
