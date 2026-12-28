import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { WorkspaceArtifactDto } from '#/lib/shared/harness-types';

import { OcrInspectorArtifact } from './ocr-inspector-artifact';

function buildArtifact(payloadJson: Record<string, unknown>): WorkspaceArtifactDto {
  return {
    id: 'art-ocr-1',
    caseId: 'case-1',
    kind: 'ocrInspector',
    title: 'Document · invoice.pdf',
    evidenceId: 'ev-1',
    payloadJson,
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
  };
}

describe('OcrInspectorArtifact', () => {
  it('renders a high-risk alert with side-by-side numeric mismatch and tab warnings', async () => {
    const user = userEvent.setup();
    const artifact = buildArtifact({
      ocr: {
        evidenceId: 'ev-1',
        caseId: 'case-1',
        engine: 'hybrid+ocr(1p)',
        totalDurationMs: 120,
        pageCount: 2,
        wordCount: 12,
        completedAt: '2026-07-01T00:00:00Z',
        pages: [
          {
            pageNumber: 1,
            width: 800,
            height: 1000,
            engine: 'visual-ocr',
            extractionMethod: 'visual_ocr_preferred',
            durationMs: 90,
            textAngleDeg: null,
            fullText: 'Total due $10,000.00',
            lines: [{ text: 'Total due $10,000.00', words: [] }],
          },
          {
            pageNumber: 2,
            width: 800,
            height: 1000,
            engine: 'embedded',
            extractionMethod: 'embedded_text',
            durationMs: 10,
            textAngleDeg: null,
            fullText: 'Appendix notes',
            lines: [{ text: 'Appendix notes', words: [] }],
          },
        ],
      },
      pdfWarnings: [
        {
          pageNumber: 1,
          chosenSource: 'visual_ocr_preferred',
          flags: ['numeric_mismatch'],
          visualDivergence: 0.62,
          embeddedNumericTokens: ['$1,000.00'],
          visualNumericTokens: ['$10,000.00'],
        },
      ],
    });

    render(<OcrInspectorArtifact artifact={artifact} evidence={undefined} onStatus={vi.fn()} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/PDF dual-layer discrepancy — verify visual pixels/i);
    expect(alert).toHaveTextContent(/visual_ocr_preferred/i);
    expect(alert).toHaveTextContent(/62% visual divergence/i);
    expect(alert).toHaveTextContent(/\$1,000\.00/);
    expect(alert).toHaveTextContent(/\$10,000\.00/);
    expect(alert).toHaveTextContent(/numeric_mismatch/i);

    const p1Tab = screen.getByRole('button', { name: /Page 1, warning: numeric_mismatch/i });
    const p2Tab = screen.getByRole('button', { name: /^Page 2$/i });
    expect(p1Tab).toBeInTheDocument();
    expect(p2Tab).toBeInTheDocument();

    await user.click(p2Tab);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('omits warning banners on clean artifacts', () => {
    const artifact = buildArtifact({
      ocr: {
        evidenceId: 'ev-1',
        caseId: 'case-1',
        engine: 'embedded-extractor',
        totalDurationMs: 15,
        pageCount: 1,
        wordCount: 3,
        completedAt: '2026-07-01T00:00:00Z',
        pages: [
          {
            pageNumber: 1,
            width: 800,
            height: 1000,
            engine: 'embedded',
            extractionMethod: 'embedded_text',
            durationMs: 15,
            textAngleDeg: null,
            fullText: 'Clean invoice text',
            lines: [{ text: 'Clean invoice text', words: [] }],
          },
        ],
      },
      pdfWarnings: [],
    });

    render(<OcrInspectorArtifact artifact={artifact} evidence={undefined} onStatus={vi.fn()} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('Clean invoice text')).toBeInTheDocument();
  });

  it('renders structured table AST headers and quoted currency cells for the active page', () => {
    const artifact = buildArtifact({
      ocr: {
        evidenceId: 'ev-csv-1',
        caseId: 'case-1',
        engine: 'csv-rfc4180',
        totalDurationMs: 2,
        pageCount: 1,
        wordCount: 5,
        completedAt: '2026-07-01T00:00:00Z',
        pages: [
          {
            pageNumber: 1,
            width: 0,
            height: 0,
            engine: 'csv-rfc4180',
            extractionMethod: 'structured_table',
            durationMs: 2,
            textAngleDeg: null,
            fullText: 'Item | Amount\nDock Fee | $1,000.00',
            lines: [],
          },
        ],
      },
      tables: [
        {
          title: 'ledger.csv',
          pageNumber: 1,
          headers: ['Item', 'Amount'],
          rows: [['Dock Fee', '$1,000.00']],
          truncated: true,
        },
      ],
    });

    render(<OcrInspectorArtifact artifact={artifact} evidence={undefined} onStatus={vi.fn()} />);

    expect(screen.getByText(/Structured tables \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/\(truncated\)/i)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Item' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Dock Fee' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '$1,000.00' })).toBeInTheDocument();
  });

  it('renders structured tables even when OCR pages are absent', () => {
    const artifact = buildArtifact({
      ocr: null,
      tables: [
        {
          title: 'Ledger',
          pageNumber: 1,
          headers: ['Item'],
          rows: [['Dock']],
          truncated: false,
        },
      ],
    });

    render(<OcrInspectorArtifact artifact={artifact} evidence={undefined} onStatus={vi.fn()} />);

    expect(screen.queryByText(/No OCR pages recorded/i)).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Item' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Dock' })).toBeInTheDocument();
  });

  it('keeps embedded header text visible and filterable on merged_dual_layer PDF pages', async () => {
    const user = userEvent.setup();
    const artifact = buildArtifact({
      ocr: {
        evidenceId: 'ev-mixed-1',
        caseId: 'case-1',
        engine: 'hybrid+ocr(1p)',
        totalDurationMs: 40,
        pageCount: 1,
        wordCount: 4,
        completedAt: '2026-07-01T00:00:00Z',
        pages: [
          {
            pageNumber: 1,
            width: 800,
            height: 1000,
            engine: 'tesseract',
            extractionMethod: 'merged_dual_layer',
            durationMs: 40,
            textAngleDeg: null,
            fullText: 'BATES-0042 CONFIDENTIAL\nTOTAL $1,000.00',
            lines: [{ text: 'TOTAL $1,000.00', words: [] }],
          },
        ],
      },
      pdfWarnings: [],
    });

    render(<OcrInspectorArtifact artifact={artifact} evidence={undefined} onStatus={vi.fn()} />);

    expect(screen.getByText('BATES-0042 CONFIDENTIAL')).toBeInTheDocument();
    expect(screen.getByText('TOTAL $1,000.00')).toBeInTheDocument();

    const filterInput = screen.getByRole('searchbox', { name: /Filter OCR text/i });
    await user.type(filterInput, 'BATES');
    expect(screen.getByText('BATES-0042 CONFIDENTIAL')).toBeInTheDocument();
    expect(screen.queryByText('TOTAL $1,000.00')).not.toBeInTheDocument();
  });
});
