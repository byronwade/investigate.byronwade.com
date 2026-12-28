import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { desktopBridge } from '#/lib/client/tauri-bridge';
import type { AlibiEvaluationDto, WorkspaceArtifactDto } from '#/lib/shared/harness-types';

import { MediaProbeArtifact } from './media-probe-artifact';

function buildMediaArtifact(): WorkspaceArtifactDto {
  return {
    id: 'media-ev-1',
    caseId: 'case-1',
    kind: 'mediaProbe',
    title: 'Media · dock_cam.mp4',
    evidenceId: 'ev-1',
    payloadJson: {
      formatName: 'mov,mp4',
      durationSeconds: 12.5,
      bitRate: 1200000,
      byteSize: 2048000,
      streams: [],
      timestamps: [
        { source: 'ntp_reference', value: '2026-07-01T12:00:00Z' },
        { source: 'dvr_clock', value: '2026-07-01T12:02:00Z' },
      ],
      timestampConflicts: [],
    },
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
  };
}

describe('MediaProbeArtifact', () => {
  it('distinguishes skewed clock ambiguity from tight synced contradictions', async () => {
    const user = userEvent.setup();
    render(<MediaProbeArtifact caseId="case-1" artifact={buildMediaArtifact()} />);

    const sourceA = screen.getByLabelText(/Source A/i);
    const sourceB = screen.getByLabelText(/Source B/i);
    const tzSelect = screen.getByLabelText(/Timezone certainty/i);
    const offsetInput = screen.getByLabelText(/Clock B offset/i);
    const uncertaintyInput = screen.getByLabelText(/Clock B uncertainty/i);
    const travelInput = screen.getByLabelText(/Required travel gap/i);
    const evalBtn = screen.getByRole('button', { name: /Evaluate interval alibi/i });

    expect(sourceA).toHaveValue('0');
    expect(sourceB).toHaveValue('1');
    expect(tzSelect).toHaveValue('explicit_utc');
    expect(travelInput).toHaveValue(0);
    expect(screen.getByText(/Clock-skew interval calibration/i)).toBeInTheDocument();

    // Evaluating with requiredTravelMs=0 must not assert an alibi contradiction.
    await user.click(evalBtn);
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Disjoint intervals \(no travel constraint\)/i,
      );
    });

    await user.clear(offsetInput);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await user.type(offsetInput, '300000');
    await user.clear(uncertaintyInput);
    await user.type(uncertaintyInput, '15000');
    await user.clear(travelInput);
    await user.type(travelInput, '180000');
    await user.click(evalBtn);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Ambiguous — verify clock/i);
    });

    await user.clear(offsetInput);
    await user.type(offsetInput, '0');
    await user.clear(uncertaintyInput);
    await user.type(uncertaintyInput, '1000');
    await user.click(evalBtn);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Provably disjoint contradiction/i);
    });
  });

  it('renders unavailable state when payloadJson is null or empty', () => {
    const nullArtifact: WorkspaceArtifactDto = {
      ...buildMediaArtifact(),
      payloadJson: null as unknown as Record<string, unknown>,
    };
    render(<MediaProbeArtifact caseId="case-1" artifact={nullArtifact} />);
    expect(screen.getByText(/Media probe data is unavailable/i)).toBeInTheDocument();
  });

  it('discards stale pending calibration result when inputs change mid-evaluation', async () => {
    const user = userEvent.setup();
    let resolvePending!: (val: AlibiEvaluationDto) => void;
    const spy = vi.spyOn(desktopBridge, 'evaluateTemporalAlibi').mockImplementationOnce(
      () =>
        new Promise<AlibiEvaluationDto>((resolve) => {
          resolvePending = resolve;
        }),
    );

    render(<MediaProbeArtifact caseId="case-1" artifact={buildMediaArtifact()} />);
    await user.click(screen.getByRole('button', { name: /Evaluate interval alibi/i }));
    await user.type(screen.getByLabelText(/Clock B offset/i), '500');

    resolvePending({
      status: 'provably_disjoint_contradiction',
      relation: 'before',
      gapMs: 60000,
      requiredTravelMs: 0,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Evaluate interval alibi/i })).toBeEnabled();
    spy.mockRestore();
  });
});
