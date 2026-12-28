import type { IncidentsModel } from './agency-types';
import { DEFAULT_CASE_ID } from './case-id';

const incidentsModel: IncidentsModel = {
  title: 'Incidents map',
  description: 'Geographic and temporal incident overlays tied to open cases — mock pins only.',
  meta: '4 pins · Chicago field',
  selectedId: 'm1',
  pins: [
    {
      id: 'm1',
      label: 'Northridge Township Hall',
      summary: 'Award vote night · badge-access anomaly cluster',
      coords: '41.921°N · 87.701°W',
      when: '11 Feb',
      tone: 'warn',
      href: `/console/cases/${DEFAULT_CASE_ID}/scene`,
    },
    {
      id: 'm2',
      label: 'Halstead depot',
      summary: 'Subcontractor cash drop allegation — uncorroborated',
      coords: '41.882°N · 87.642°W',
      when: '22 Jan',
      tone: 'muted',
    },
    {
      id: 'm3',
      label: 'Vendor warehouse — invoice staging',
      summary: 'Walkthrough pending · access request open',
      coords: '41.867°N · 87.689°W',
      when: 'pending',
      tone: 'warn',
      href: `/console/cases/${DEFAULT_CASE_ID}/scene`,
    },
    {
      id: 'm4',
      label: 'Cortland remittance desk',
      summary: 'Wire pattern observation · no scene package yet',
      coords: '41.895°N · 87.628°W',
      when: '18 Nov',
      tone: 'ok',
    },
  ],
};

export function getIncidents(): IncidentsModel {
  return incidentsModel;
}
