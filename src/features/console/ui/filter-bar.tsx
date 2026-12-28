import type * as React from 'react';
import { ActionButton } from '#/components/ui/action-button';

import { cn } from '#/lib/utils';

export function FilterBar({
  options,
  value,
  onChange,
  legend = 'Filters',
  className,
}: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  legend?: string;
  className?: string;
}): React.JSX.Element {
  return (
    <fieldset className={cn('-mx-1 min-w-0 border-0 p-0', className)}>
      <legend className="sr-only">{legend}</legend>
      <div className="flex flex-wrap gap-2 p-1">
        {options.map((option) => (
          <ActionButton
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className="console-filter shrink-0"
            aria-pressed={value === option}
          >
            {option}
          </ActionButton>
        ))}
      </div>
    </fieldset>
  );
}
