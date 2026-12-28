export type PdfPageInput = {
  pageNumber: number;
  embeddedText: string;
  rasterCoverageRatio: number;
  hasWordBoxes: boolean;
  visualOcrText?: string;
};

export type PdfQualityMetrics = {
  nonWhitespaceChars: number;
  printableRatio: number;
  replacementCharRatio: number;
  cidTokenCount: number;
  controlCharRatio: number;
};

export type PdfGuardrailFlag =
  | 'empty_or_sparse_stream'
  | 'broken_tounicode_cmap'
  | 'high_raster_coverage'
  | 'missing_word_boxes'
  | 'numeric_mismatch'
  | 'text_layer_mismatch'
  | 'hidden_injection_signal';

export type PdfGuardrailDecision = {
  pageNumber: number;
  runsOcr: boolean;
  chosenSource: 'embedded' | 'visual_ocr' | 'merged_dual_layer';
  flags: PdfGuardrailFlag[];
  quality: PdfQualityMetrics;
  visualDivergenceScore: number;
  embeddedNumericTokens: string[];
  visualNumericTokens: string[];
};

const DEFAULT_MIN_EMBEDDED_CHARS = 20;
const HIGH_RASTER_THRESHOLD = 0.05;
const MIN_PRINTABLE_RATIO = 0.85;
const MAX_REPLACEMENT_RATIO = 0.01;
const MAX_CONTROL_RATIO = 0.02;
const DIVERGENCE_THRESHOLD = 0.25;

const CID_TOKEN_REGEX = /cid:\d+/gi;
const HIDDEN_UNICODE_REGEX = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const INJECTION_PATTERNS = [
  /ignore\s+previous\s+instructions/i,
  /system\s+override/i,
  /disregard\s+prior/i,
];
const NUMERIC_DATE_REGEX =
  /(?:\$\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\$\d+(?:\.\d{2})?|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{3,}\b)/g;

export function evaluateNaivePdfGate(
  page: PdfPageInput,
  minEmbeddedChars = DEFAULT_MIN_EMBEDDED_CHARS,
): { runsOcr: boolean; chosenSource: 'embedded' | 'visual_ocr' } {
  const nonWhitespace = page.embeddedText.replace(/\s+/g, '').length;
  if (nonWhitespace >= minEmbeddedChars) {
    return { runsOcr: false, chosenSource: 'embedded' };
  }
  return { runsOcr: true, chosenSource: 'visual_ocr' };
}

export function computeStreamQuality(text: string): PdfQualityMetrics {
  let nonWhitespaceChars = 0;
  let printableChars = 0;
  let replacementChars = 0;
  let controlChars = 0;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const ch = text[i] ?? '';
    if (/\s/.test(ch)) {
      continue;
    }
    nonWhitespaceChars += 1;
    if (code === 0xfffd) {
      replacementChars += 1;
      continue;
    }
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) {
      controlChars += 1;
      continue;
    }
    if ((code >= 0x20 && code <= 0x7e) || code >= 0xa0) {
      printableChars += 1;
    }
  }

  const cidMatches = text.match(CID_TOKEN_REGEX);
  const cidTokenCount = cidMatches ? cidMatches.length : 0;

  if (nonWhitespaceChars === 0) {
    return {
      nonWhitespaceChars: 0,
      printableRatio: 0,
      replacementCharRatio: 0,
      cidTokenCount,
      controlCharRatio: 0,
    };
  }

  return {
    nonWhitespaceChars,
    printableRatio: printableChars / nonWhitespaceChars,
    replacementCharRatio: replacementChars / nonWhitespaceChars,
    cidTokenCount,
    controlCharRatio: controlChars / nonWhitespaceChars,
  };
}

export function extractNumericDateTokens(text: string): string[] {
  const matches = text.match(NUMERIC_DATE_REGEX);
  if (!matches) {
    return [];
  }
  const unique = new Set<string>();
  for (const token of matches) {
    unique.add(token.trim());
  }
  return [...unique].sort();
}

function tokenizeNormalized(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9$./-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  return new Set(tokens);
}

export function computeTokenJaccardDivergence(a: string, b: string): number {
  const setA = tokenizeNormalized(a);
  const setB = tokenizeNormalized(b);
  if (setA.size === 0 && setB.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) {
    return 0;
  }
  return 1 - intersection / union;
}

function hasHiddenInjectionPattern(embedded: string, visual: string): boolean {
  const embeddedHasHidden = HIDDEN_UNICODE_REGEX.test(embedded);
  const visualHasHidden = HIDDEN_UNICODE_REGEX.test(visual);
  if (embeddedHasHidden && !visualHasHidden) {
    return true;
  }
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(embedded) && !pattern.test(visual)) {
      return true;
    }
  }
  return false;
}

function arraysEqual(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function evaluatePdfPageGuardrail(page: PdfPageInput): PdfGuardrailDecision {
  const quality = computeStreamQuality(page.embeddedText);
  const flags: PdfGuardrailFlag[] = [];

  const isSparse = quality.nonWhitespaceChars < DEFAULT_MIN_EMBEDDED_CHARS;
  if (isSparse) {
    flags.push('empty_or_sparse_stream');
  }

  const isBrokenCmap =
    quality.nonWhitespaceChars > 0 &&
    (quality.printableRatio < MIN_PRINTABLE_RATIO ||
      quality.replacementCharRatio > MAX_REPLACEMENT_RATIO ||
      quality.cidTokenCount > 0 ||
      quality.controlCharRatio > MAX_CONTROL_RATIO);
  if (isBrokenCmap) {
    flags.push('broken_tounicode_cmap');
  }

  const hasHighRaster = page.rasterCoverageRatio > HIGH_RASTER_THRESHOLD;
  if (hasHighRaster) {
    flags.push('high_raster_coverage');
  }

  if (!page.hasWordBoxes) {
    flags.push('missing_word_boxes');
  }

  const embeddedNumericTokens = extractNumericDateTokens(page.embeddedText);
  const visualNumericTokens =
    page.visualOcrText !== undefined ? extractNumericDateTokens(page.visualOcrText) : [];
  let visualDivergenceScore = 0;
  let hasNumericMismatch = false;
  let hasHiddenInjection = false;

  if (page.visualOcrText !== undefined && quality.nonWhitespaceChars > 0) {
    visualDivergenceScore = computeTokenJaccardDivergence(page.embeddedText, page.visualOcrText);
    if (!arraysEqual(embeddedNumericTokens, visualNumericTokens)) {
      hasNumericMismatch = true;
      flags.push('numeric_mismatch');
    }
    if (visualDivergenceScore > DIVERGENCE_THRESHOLD) {
      flags.push('text_layer_mismatch');
    }
    if (hasHiddenInjectionPattern(page.embeddedText, page.visualOcrText)) {
      hasHiddenInjection = true;
      flags.push('hidden_injection_signal');
    }
  }

  let chosenSource: 'embedded' | 'visual_ocr' | 'merged_dual_layer' = 'embedded';
  if (isSparse || isBrokenCmap || hasNumericMismatch || hasHiddenInjection) {
    chosenSource = 'visual_ocr';
  } else if (hasHighRaster) {
    chosenSource = 'merged_dual_layer';
  }

  const runsOcr =
    isSparse ||
    isBrokenCmap ||
    hasHighRaster ||
    !page.hasWordBoxes ||
    hasNumericMismatch ||
    hasHiddenInjection;

  return {
    pageNumber: page.pageNumber,
    runsOcr,
    chosenSource,
    flags,
    quality,
    visualDivergenceScore,
    embeddedNumericTokens,
    visualNumericTokens,
  };
}
