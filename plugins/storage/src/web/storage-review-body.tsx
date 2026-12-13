/**
 * The middle of both Storage review dialogs: the region that scrolls between the fixed title and
 * the fixed footer (a tab stop, so the keyboard reaches what is below the fold), the empty or
 * failed state, and the placeholder rows while the first read runs.
 */
import type { ReactNode } from "react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";

export function ReviewBody({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5 scroll-fade-y [--scroll-fade-size:--spacing(8)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
    >
      {children}
    </div>
  );
}

/** Nothing to list, or why the list could not be read. */
export function ReviewEmpty({ children }: { children: ReactNode }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The first read is running: what it is doing, in words, over rows of placeholders. */
export function ReviewWaiting({ label }: { label?: string }) {
  return (
    <div className="flex flex-col gap-3">
      {label !== undefined && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-label={label} />
          <span aria-hidden>{label}</span>
        </p>
      )}
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}
