/**
 * The frame both Storage reviews share (Clean up temporary files, the chats list), each a page of
 * its own under Conversations & storage; Settings draws its top and the trail back.
 *
 * - `ReviewPage`: what narrows the list, and the review. The foot is Settings' to place, under what
 *   scrolls (`SettingsPageProps.foot`).
 * - The empty or failed state, and the placeholder rows while the first read runs.
 */
import { useRef, type ReactNode } from "react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  InsetGroup,
  InsetGroupContent,
  Item,
  ItemContent,
  ItemMedia,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { useSwapFade } from "./swap-fade";

export function ReviewPage({
  label,
  controls,
  view,
  children,
}: {
  /** The page's name, for the region. */
  label: string;
  /** What narrows the list. */
  controls: ReactNode;
  /** What the review shows (waiting, failed, empty, the list): a change fades the new one in. */
  view: string;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  useSwapFade([body], view);
  return (
    <section data-slot="storage-review" aria-label={label} className="flex flex-col gap-6">
      {controls}
      <div ref={body} className="flex flex-col gap-6">
        {children}
      </div>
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

/** The first read is running: what it is doing, in words, over a card of placeholder rows. */
export function ReviewWaiting({ label }: { label?: string }) {
  return (
    <div className="flex flex-col gap-3">
      {label !== undefined && (
        <p className="flex items-center gap-2 px-4 text-sm text-muted-foreground">
          <Spinner aria-label={label} />
          <span aria-hidden>{label}</span>
        </p>
      )}
      <InsetGroup aria-hidden>
        <InsetGroupContent>
          {["w-40", "w-56", "w-48", "w-32"].map((width) => (
            <Item key={width} size="sm">
              <ItemMedia>
                <Skeleton className="size-4" />
              </ItemMedia>
              <ItemContent className="gap-1.5">
                <Skeleton className={`h-4 max-w-full ${width}`} />
                <Skeleton className="h-3 w-24" />
              </ItemContent>
            </Item>
          ))}
        </InsetGroupContent>
      </InsetGroup>
    </div>
  );
}
