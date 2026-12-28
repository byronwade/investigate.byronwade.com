import type { EnhancementRecipeDto, EpistemicStatus } from './harness-types';

// Keep client display helpers independent of the runtime validation schemas.
export const DEFAULT_ENHANCEMENT_RECIPE: EnhancementRecipeDto = {
  exposureEv: 0,
  contrast: 0,
  sharpen: 0,
  rotateDeg: 0,
  grayscale: false,
  channel: 'all',
  crop: null,
  redactions: [],
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function shortHash(hex: string, len = 12): string {
  return hex.length > len ? `${hex.slice(0, len)}…` : hex;
}

export function epistemicLabel(status: EpistemicStatus): string {
  switch (status) {
    case 'verified':
      return 'Verified';
    case 'corroborated':
      return 'Corroborated';
    case 'reported':
      return 'Reported';
    case 'inferred':
      return 'Inferred';
    case 'conflicting':
      return 'Conflicting';
    case 'unknown':
      return 'Unknown';
  }
}
