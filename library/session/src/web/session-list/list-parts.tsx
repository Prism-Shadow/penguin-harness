/**
 * The small parts every group of the sidebar's list shares, on the kit's Sidebar menu: the rows
 * that hold a group's place while its first page loads, the quiet line for a group with nothing
 * in it, and the "show more" / "show less" rows under a group.
 */
import type { ReactNode } from "react";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

/** Skeleton rows that hold the list's place while its first page loads. */
export function ListWaiting({ rows }: { rows: number }) {
  return (
    <SidebarMenu role="status" aria-label={S.common.loading}>
      {Array.from({ length: rows }, (_, i) => (
        <SidebarMenuItem key={i}>
          <SidebarMenuSkeleton />
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/** A quiet line in the list (nothing here, nothing matched). */
export function ListNote({ children }: { children: ReactNode }) {
  return <p className="px-2 py-1.5 text-xs text-muted-foreground">{children}</p>;
}

/** A "more"-style row: a small, muted menu button; disabled and saying so while it loads. */
export function ListMoreRow({
  label,
  pending = false,
  onClick,
}: {
  label: string;
  pending?: boolean;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={onClick}
        className="text-muted-foreground"
      >
        {pending && <Spinner />}
        <span>{pending ? S.common.loading : label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
