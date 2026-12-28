export type ResearchPriority = {
  title: string;
  objective: string;
  limit: string;
  question: string;
  next: string;
};

export const priorities: readonly ResearchPriority[] = [
  {
    title: 'Tamper-evident custody representation',
    objective:
      'Represent ordered custody and record histories so unchanged links stay verifiable after local edits.',
    limit:
      'Segment digests add metadata overhead and do not authenticate authorship by themselves.',
    question:
      'When does content-defined segmentation recover more verified links than flat block hashing?',
    next: 'Complete independent review of INV-RES-0001-R01 before authorizing any local trial.',
  },
  {
    title: 'Timeline consistency and ordering proofs',
    objective:
      'Detect insertions, gaps, and reordering across heterogeneous event sources without losing provenance.',
    limit:
      'Synthetic record sequences exclude clock skew, missing logs, and disputed witness times.',
    question: 'Which boundary markers remain stable under interior timeline insertions?',
    next: 'Specify real redacted trace classes and clock-uncertainty controls before testing.',
  },
  {
    title: 'Cross-reference integrity under mutation',
    objective:
      'Quantify how appending or amending cross-references affects downstream verification cost.',
    limit:
      'Trailing edits can invalidate an entire final segment even when prior records stay intact.',
    question:
      'How should append-heavy records isolate tail invalidation without excessive metadata?',
    next: 'Compare capped trailing segments and Merkle prefix proofs against fixed blocks.',
  },
  {
    title: 'Exact identity versus similarity signals',
    objective:
      'Keep cryptographic byte identity, canonical structural equality, and heuristic similarity strictly distinct.',
    limit: 'A high similarity score never proves two records share the same underlying bytes.',
    question:
      'Which conformance cases catch accidental conflation of similarity with verified proof?',
    next: 'Build positive, near-match, and tampered test vectors tied to immutable digests.',
  },
  {
    title: 'Reproducible bounded review workflows',
    objective:
      'Enforce explicit human authority, offline verification, and transparent negative findings before publication.',
    limit:
      'Signing verification confirms key possession, not the scientific truth of an assertion.',
    question: 'How small can the auditable chain remain while preserving full replay and rollback?',
    next: 'Verify backup restoration and custody procedures on an isolated clean checkout.',
  },
];
