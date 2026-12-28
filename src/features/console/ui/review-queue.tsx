import { useState } from 'react';
import { Button } from '#/components/ui/button';
import { consoleActionClass } from './console-action';
import { useConsoleToast } from './console-toast';

// Reviews change this view only. Keep the fixture order and forget the history on navigation.
export function useReviewQueue<T extends { id: string }>(
  initial: T[],
  label: (item: T) => string,
  onRestore?: (item: T) => void,
) {
  const { push } = useConsoleToast();
  const [removed, setRemoved] = useState<T[]>([]);
  const last = removed.at(-1);
  const items = initial.filter((item) => !removed.some((entry) => entry.id === item.id));
  function remove(item: T) {
    setRemoved((current) => [...current, item]);
  }
  function undo() {
    if (!last) return;
    setRemoved((current) => current.slice(0, -1));
    onRestore?.(last);
    push(`Restored · ${label(last)}`);
  }
  const undoAction = last ? (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className={consoleActionClass}
      onClick={undo}
      aria-label={`Undo · ${label(last)}`}
    >
      Undo
    </Button>
  ) : null;
  return { items, remove, undoAction };
}
