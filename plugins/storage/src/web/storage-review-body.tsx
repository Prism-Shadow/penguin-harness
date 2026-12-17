/**
 * The frame both Storage review flows share (Clean up temporary files, the chats list). A flow
 * takes the Storage page's place in the pane, it does not open over it:
 *
 * - `ReviewFlow`: the trail back to the page (Storage › the flow's name), the flow's filters, the
 *   review in its own scrolling region between them and the foot (a tab stop, so the keyboard
 *   reaches what is below the fold), and the foot held at the pane's bottom edge. Escape goes back
 *   to the page rather than closing Settings; while a delete runs nothing goes back.
 * - The empty or failed state, and the placeholder rows while the first read runs.
 */
import { useEffect, useRef, type ReactNode } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Empty,
  EmptyDescription,
  EmptyHeader,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";
import { useSwapFade } from "./swap-fade";

export function ReviewFlow({
  title,
  busy,
  onBack,
  controls,
  foot,
  view,
  children,
}: {
  /** The flow's name: the trail's last step, and the region's name. */
  title: string;
  /** A delete is running: the way back waits for it. */
  busy: boolean;
  onBack: () => void;
  /** The filters, fixed above the list. */
  controls: ReactNode;
  /** The count and Delete, fixed under the list. */
  foot: ReactNode;
  /** What the review shows (waiting, failed, empty, the list): a change fades the new one in. */
  view: string;
  children: ReactNode;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const region = useRef<HTMLDivElement>(null);
  useSwapFade([region], view);
  // The button that opened the flow is gone with the page: the keyboard continues from the way back.
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  return (
    <section
      data-slot="storage-review"
      aria-label={title}
      className="flex h-full min-h-0 flex-col gap-4"
      onKeyDown={(e) => {
        // A popup the flow opened (a select's list) is portaled out of this box and answers its
        // own Escape; one pressed inside the box goes back instead of closing Settings.
        if (e.key !== "Escape" || !e.currentTarget.contains(e.target as Node)) return;
        e.stopPropagation();
        if (!busy) onBack();
      }}
    >
      <Breadcrumb aria-label={title} className="shrink-0">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink
              // kit-native: the trail's first step goes back in the page's state, so it is a button, not a link
              render={<button type="button" ref={back} disabled={busy} />}
              onClick={onBack}
            >
              {S.storage.title}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className="shrink-0">{controls}</div>
      {/* The 4px inset keeps the focus rings of the list's edge controls inside the box that clips it. */}
      <div
        ref={region}
        role="region"
        aria-label={title}
        tabIndex={0}
        className="scroll-fade-y -mx-1 flex min-h-48 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-4 [--scroll-fade-size:--spacing(8)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
      >
        {children}
      </div>
      {foot}
    </section>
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
