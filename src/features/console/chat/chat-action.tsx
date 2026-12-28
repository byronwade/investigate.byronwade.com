import type * as React from 'react';
import { Button } from '#/components/ui/button';
import { consoleActionClass } from '#/features/console/ui/console-action';
import { cn } from '#/lib/utils';

export function ChatAction({
  label,
  className,
  ...props
}: React.ComponentProps<'button'> & { label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={cn(consoleActionClass, 'chat-action', className)}
      aria-label={label}
      title={label}
      {...props}
    />
  );
}
