import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import { cn } from '#/lib/utils';
import { SidebarNav } from './sidebar-nav';

export function Sidebar({
  variant = 'case',
  caseId = DEFAULT_CASE_ID,
  className,
}: {
  variant?: 'agency' | 'case';
  caseId?: string;
  className?: string;
}) {
  return (
    <aside aria-label="Console navigation" className={cn('console-sidebar', className)}>
      <SidebarNav variant={variant} caseId={caseId} />
    </aside>
  );
}
