import { useHydrated } from '@tanstack/react-router';
import type { ComponentProps } from 'react';

// SSR displays the control immediately. Only accept input once its handler is attached.
export function ActionButton({ disabled, ...props }: ComponentProps<'button'>) {
  const hydrated = useHydrated();
  return <button type="button" {...props} disabled={!hydrated || disabled} />;
}
