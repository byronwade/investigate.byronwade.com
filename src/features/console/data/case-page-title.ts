import { getCase } from './getters';

export function casePageTitle(caseId: string, label: string) {
  const record = getCase(caseId);
  return record ? [label, record.title].join(' · ') : label;
}
