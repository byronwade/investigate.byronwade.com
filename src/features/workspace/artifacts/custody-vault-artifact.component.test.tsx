import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const exportCustodyManifestMock = vi.fn();
const exportCaseUcoJsonLdMock = vi.fn();

vi.mock('#/lib/client/tauri-bridge', () => ({
  desktopBridge: {
    exportCustodyManifest: (...args: unknown[]) => exportCustodyManifestMock(...args),
    exportCaseUcoJsonLd: (...args: unknown[]) => exportCaseUcoJsonLdMock(...args),
    verifyCaseIntegrity: vi.fn(),
  },
}));

import type { WorkspaceArtifactDto } from '#/lib/shared/harness-types';

import { CustodyVaultArtifact } from './custody-vault-artifact';

function buildArtifact(): WorkspaceArtifactDto {
  return {
    id: 'vault-case-1',
    caseId: 'case-1',
    kind: 'custodyVault',
    title: 'Custody & Integrity',
    evidenceId: null,
    payloadJson: {
      checks: [],
      chainVerification: {
        valid: true,
        eventCount: 2,
        brokenAtSeq: null,
        detail: 'Verified 2 hash-chained custody events',
      },
    },
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
  };
}

describe('CustodyVaultArtifact', () => {
  beforeEach(() => {
    exportCustodyManifestMock.mockReset();
    exportCaseUcoJsonLdMock.mockReset();
    exportCustodyManifestMock.mockResolvedValue({ caseId: 'case-1' });
    exportCaseUcoJsonLdMock.mockResolvedValue({ '@context': {}, '@graph': [] });
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock'),
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  it('exports both custody manifest and CASE/UCO JSON-LD bundles with status feedback', async () => {
    const user = userEvent.setup();
    const onStatus = vi.fn();

    render(<CustodyVaultArtifact caseId="case-1" artifact={buildArtifact()} onStatus={onStatus} />);

    await user.click(screen.getByRole('button', { name: /Export manifest/i }));
    await waitFor(() => {
      expect(exportCustodyManifestMock).toHaveBeenCalledWith('case-1');
    });
    expect(onStatus).toHaveBeenCalledWith('Exported chain-of-custody JSON manifest');

    await user.click(screen.getByRole('button', { name: /Export CASE\/UCO/i }));
    await waitFor(() => {
      expect(exportCaseUcoJsonLdMock).toHaveBeenCalledWith('case-1');
    });
    expect(onStatus).toHaveBeenCalledWith('Exported CASE/UCO JSON-LD bundle');
  });
});
