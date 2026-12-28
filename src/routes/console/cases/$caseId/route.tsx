import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { getCase, getOverview } from '#/features/console/data/getters';
import { CaseNotFound } from '#/features/console/shell/case-not-found';
import { CaseShell } from '#/features/console/shell/case-shell';
import { OverviewRailPanel } from '#/features/console/ui/overview-rail-panel';

export const Route = createFileRoute('/console/cases/$caseId')({
  component: CaseLayout,
});

function CaseLayout() {
  const { caseId } = Route.useParams();
  const caseRecord = getCase(caseId);
  const viewingOverview = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === '/console/cases/$caseId/overview'),
  });
  const overview = viewingOverview ? getOverview(caseId) : null;

  if (!caseRecord) {
    return <CaseNotFound caseId={caseId} />;
  }

  // Render the inspector with the first response so hydration never resizes the sheet.
  return (
    <CaseShell
      caseRecord={caseRecord}
      rail={overview ? <OverviewRailPanel rail={overview.rail} /> : null}
    >
      <Outlet />
    </CaseShell>
  );
}
