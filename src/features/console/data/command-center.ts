import type { CommandCenterModel } from './agency-types';
import { DEFAULT_CASE_ID } from './case-id';

const commandCenter: CommandCenterModel = {
  greeting: 'Good morning, Dayo',
  summary: [
    '61 open cases',
    'assistants ran overnight on 12 of them',
    '18 decisions waiting on a human',
  ],
  waiting: {
    id: 'waiting',
    title: 'Waiting on you — soonest 4 of 11',
    hint: 'no assistant can complete any of these — each one is a human-only decision',
    rows: [
      {
        id: 'w1',
        primary: 'Northridge',
        secondary: 'Accept a potentially exculpatory finding and route it to the prosecution team',
        meta: 'brady review',
        due: 'due 04 Mar',
        tone: 'warn',
        href: `/console/cases/${DEFAULT_CASE_ID}/overview`,
      },
      {
        id: 'w2',
        primary: 'Northridge',
        secondary: 'Elevate a person of interest to subject — requires a written factual basis',
        meta: 'role elevation',
        due: 'today',
        tone: 'warn',
        href: `/console/cases/${DEFAULT_CASE_ID}/people`,
      },
      {
        id: 'w3',
        primary: 'Halstead Transit',
        secondary:
          'Approve a warrant affidavit — every assertion is source-cited, none are assistant-authored facts',
        meta: 'probable cause',
        due: '2 days',
        tone: 'danger',
      },
      {
        id: 'w4',
        primary: 'Cortland Wire',
        secondary:
          'Confirm redactions before defense production — assistant proposed, human must confirm',
        meta: 'disclosure',
        due: '06 Mar',
        tone: 'warn',
      },
    ],
  },
  overnight: {
    id: 'overnight',
    title: 'Assistant runs overnight',
    hint: 'every run is logged with the records it read and the records it was denied',
    rows: [
      {
        id: 'r8841',
        primary: 'RUN 8841 · Northridge',
        secondary: 'Contradiction sweep — 3 found, 1 potentially exculpatory',
        meta: '41 read · 4 denied',
        due: 'running',
        tone: 'sensor',
      },
      {
        id: 'r8836',
        primary: 'RUN 8836 · Halstead Transit',
        secondary:
          'Drafted a warrant affidavit from verified records only — 0 unsupported assertions',
        meta: '88 read · 0 denied',
        due: 'complete',
        tone: 'ok',
      },
      {
        id: 'r8831',
        primary: 'RUN 8831 · Cortland Wire',
        secondary: 'Retention hold check across 6 systems — 2 holds expiring this week',
        meta: '12 read · 1 denied',
        due: 'complete',
        tone: 'ok',
      },
    ],
  },
  attention: {
    id: 'attention',
    title: 'Squad attention',
    hint: 'surface items from shared queues that are not yet assigned to you',
    rows: [
      {
        id: 'a1',
        primary: 'Intake backlog',
        secondary: '24 tips awaiting triage classification',
        meta: 'intake',
        due: 'open',
        tone: 'warn',
        href: '/console/intake',
      },
      {
        id: 'a2',
        primary: 'Prosecution packet',
        secondary: 'Northridge Brady index incomplete for next production',
        meta: 'prosecution',
        due: 'flagged',
        tone: 'danger',
        href: '/console/prosecution',
      },
    ],
  },
};

export function getCommandCenter(): CommandCenterModel {
  return commandCenter;
}
