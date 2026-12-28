'use client';

import { DownloadSimple } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { Warning } from '@phosphor-icons/react/dist/csr/Warning';
import type * as React from 'react';
import { useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ScrollArea } from '#/components/ui/scroll-area';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import { shortHash } from '#/lib/shared/harness-display';
import type { IntegrityReportDto, WorkspaceArtifactDto } from '#/lib/shared/harness-types';

export function CustodyVaultArtifact({
  caseId,
  artifact,
  onStatus,
}: {
  caseId: string;
  artifact: WorkspaceArtifactDto;
  onStatus: (msg: string) => void;
}): React.JSX.Element {
  const initialChecks = Array.isArray(artifact.payloadJson.checks)
    ? (artifact.payloadJson.checks as IntegrityReportDto['checks'])
    : [];
  const initialChain = artifact.payloadJson.chainVerification as
    | IntegrityReportDto['chainVerification']
    | undefined;

  const [report, setReport] = useState<IntegrityReportDto | null>(() =>
    initialChain
      ? {
          caseId,
          checkedAt: artifact.updatedAt,
          totalFiles: initialChecks.length,
          verifiedFiles: initialChecks.filter((c) => c.ok).length,
          checks: initialChecks,
          chainVerification: initialChain,
        }
      : null,
  );
  const [verifying, setVerifying] = useState(false);

  async function runVerify() {
    setVerifying(true);
    try {
      const next = await desktopBridge.verifyCaseIntegrity(caseId);
      setReport(next);
      onStatus(
        next.verifiedFiles === next.totalFiles && next.chainVerification.valid
          ? `Integrity verified: ${next.verifiedFiles}/${next.totalFiles} files match`
          : 'Integrity warning detected — review mismatches',
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setVerifying(false);
    }
  }

  async function exportManifest() {
    try {
      const manifest = await desktopBridge.exportCustodyManifest(caseId);
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `custody-manifest-${caseId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onStatus('Exported chain-of-custody JSON manifest');
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Export failed');
    }
  }

  async function exportCaseUco() {
    try {
      const bundle = await desktopBridge.exportCaseUcoJsonLd(caseId);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/ld+json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `case-uco-${caseId}.jsonld`;
      a.click();
      URL.revokeObjectURL(url);
      onStatus('Exported CASE/UCO JSON-LD bundle');
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'CASE/UCO export failed');
    }
  }

  const allOk =
    report !== null && report.verifiedFiles === report.totalFiles && report.chainVerification.valid;

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {allOk ? (
              <ShieldCheck
                aria-hidden="true"
                weight="duotone"
                className="size-4 text-[var(--console-activity)]"
              />
            ) : (
              <Warning
                aria-hidden="true"
                weight="duotone"
                className="size-4 text-[var(--console-sensor)]"
              />
            )}
            <span className="text-[13px] font-medium text-[var(--console-ink)]">
              {report
                ? `${report.verifiedFiles}/${report.totalFiles} originals verified · chain ${report.chainVerification.valid ? 'valid' : 'broken'}`
                : 'Ready to verify sealed vault'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="console-action gap-1.5"
              onClick={exportCaseUco}
            >
              <DownloadSimple aria-hidden="true" className="size-3.5" />
              Export CASE/UCO
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="console-action gap-1.5"
              onClick={exportManifest}
            >
              <DownloadSimple aria-hidden="true" className="size-3.5" />
              Export manifest
            </Button>
            <Button
              type="button"
              size="sm"
              className="console-action"
              disabled={verifying}
              onClick={runVerify}
            >
              {verifying ? 'Hashing…' : 'Re-verify hashes'}
            </Button>
          </div>
        </div>

        {report ? (
          <>
            <div className="console-panel console-panel-pad space-y-1">
              <p className="console-meta">Hash-chained custody log</p>
              <p className="text-[13px] text-[var(--console-ink)]">
                {report.chainVerification.detail}
              </p>
            </div>

            <ul className="console-list">
              {report.checks.map((check) => (
                <li
                  key={check.evidenceId}
                  className="console-row flex-col items-stretch gap-1 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                      {check.originalFilename}
                    </span>
                    <Badge
                      variant={check.ok ? 'secondary' : 'destructive'}
                      className="rounded-md text-[11px]"
                    >
                      {check.ok ? 'verified' : 'mismatch'}
                    </Badge>
                  </div>
                  <p className="console-meta">
                    BLAKE3 {shortHash(check.expectedBlake3, 18)} · SHA-256{' '}
                    {shortHash(check.expectedSha256, 18)}
                  </p>
                  <p className="text-[12px] text-[var(--console-muted)]">{check.detail}</p>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </ScrollArea>
  );
}
