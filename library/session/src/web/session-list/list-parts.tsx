/**
 * The small parts every group of the sidebar's list shares, on the kit's Sidebar menu: the rows
 * that hold a group's place while its first page loads, the quiet line for a group with nothing
 * in it, and the "show more" / "show less" rows under a group.
 */
import type { ReactNode } from "react";
import {
  MotionItem,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

import { CrossFade } from "./list-motion";

/**
 * The leading slot of a row with no icon of its own (a conversation, a draft, "Show more"): the
 * width of a group row's icon, which follows the text size and not the theme pack's spacing
 * (kubai-size.ts), so the row's text starts exactly under its group's name in every pack.
 */
export const ICON_BOX = { width: "1rem" } as const;

/**
 * Skeleton rows that hold the list's place while its first page loads. Each is as tall as a
 * conversation's row, so a group that knows how many are coming holds their exact room.
 */
export function ListWaiting({ rows }: { rows: number }) {
  return (
    <SidebarMenu compact role="status" aria-label={S.common.loading}>
      {Array.from({ length: rows }, (_, i) => (
        <SidebarMenuItem key={i}>
          <SidebarMenuSkeleton className="h-(--sidebar-row) ps-7.5" />
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/** A quiet line in the list (nothing here, nothing matched). */
export function ListNote({ children }: { children: ReactNode }) {
  return <p className="px-2 py-1.5 text-xs text-muted-foreground">{children}</p>;
}

/**
 * A "more"-style row: a small, muted menu button; while it loads it says so, does nothing and
 * keeps the keyboard's focus. It is a
 * `MotionItem`, so put it in a `MotionList`: it fades in and out with the rows it reveals.
 * `layoutDependency` names the rows above it, as the session rows' does: it glides when they
 * change, and sits still through a re-render that moved nothing of the list (the sidebar folding
 * or unfolding).
 */
export function ListMoreRow({
  label,
  pending = false,
  reveals = false,
  layoutDependency,
  onClick,
}: {
  label: string;
  pending?: boolean;
  /** Whether it shows more rows above itself, and not fewer. */
  reveals?: boolean;
  layoutDependency?: string;
  onClick: () => void;
}) {
  return (
    <MotionItem
      // motion's own prop, passed through to the row's motion element.
      {...(layoutDependency === undefined ? {} : ({ layoutDependency } as object))}
      render={<SidebarMenuItem />}
    >
      <SidebarMenuButton
        // The rows' own size, so its words start where their titles do in every theme.
        size="compact"
        data-reveals={reveals || undefined}
        aria-disabled={pending || undefined}
        aria-busy={pending || undefined}
        onClick={pending ? undefined : onClick}
        className="text-xs text-muted-foreground"
      >
        {/* One icon in, under the titles of the rows it reveals. */}
        <span aria-hidden className="shrink-0" style={ICON_BOX} />
        {/* "Show 20 more" and its loading line cross-fade in place. */}
        <CrossFade
          inline
          swapKey={pending}
          className="min-w-0 flex-1"
          layerClassName="flex items-center gap-2"
        >
          <span className="truncate">{pending ? S.common.loading : label}</span>
          {/* After the words, so they start where the titles do. */}
          {pending && <Spinner />}
        </CrossFade>
      </SidebarMenuButton>
    </MotionItem>
  );
}
