// Adapted from Kiranism/next-shadcn-dashboard-starter (MIT, (c) Kiranism), customized for RTL/Persian.
import { cn } from '@/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='skeleton'
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
