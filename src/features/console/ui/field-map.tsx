import type { ReactNode } from 'react';
import { ActionButton } from '#/components/ui/action-button';
import diagram from './field-map.svg?url';

// Illustrative positions in the local diagram. They are never used for geocoding.
const points = [
  { left: '38%', top: '42%' },
  { left: '69%', top: '60%' },
  { left: '20%', top: '72%' },
  { left: '54%', top: '27%' },
];

export function FieldMap({ children }: { children: ReactNode }) {
  return (
    <div className="field-map" data-tone="dark">
      <img src={diagram} width={850} height={500} alt="" className="absolute inset-0 size-full" />
      {children}
      <span className="absolute bottom-3 right-3 rounded-sm bg-[var(--canvas)] px-2 py-1 font-mono text-[10px] text-[var(--body)]">
        Illustrative map
      </span>
    </div>
  );
}

type MarkerProps = { index: number; selected: boolean; label: string; onSelect?: () => void };

export function MapMarker({ index, selected, label, onSelect }: MarkerProps) {
  const position = points[index];
  const marker = <span className="field-point" />;
  if (onSelect) {
    return (
      <ActionButton
        type="button"
        style={position}
        className="field-marker"
        aria-pressed={selected}
        aria-label={label}
        title={label}
        onClick={onSelect}
      >
        {marker}
      </ActionButton>
    );
  }
  return (
    <span style={position} aria-hidden="true" className="field-marker" data-selected={selected}>
      {marker}
    </span>
  );
}
