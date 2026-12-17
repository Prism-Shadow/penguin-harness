/**
 * One group of the sidebar's list (a Workspace, an Agent, a time bucket, the drafts), as the
 * kit's collapsible sidebar group: a `Collapsible` around a `SidebarGroup` whose
 * `SidebarGroupLabel` is the fold toggle (leading icon, name, the machine that tells two of the
 * same name apart, the count, a pin mark while pinned, the chevron), the group's actions after
 * it — shown on hover and focus, and always on a touch screen — and its rows in the
 * `CollapsibleContent`, rendered only while open or closing.
 *
 * The header sticks under the list's own head while its rows scroll past (sticky-heads.tsx), so
 * the rows on screen always say which group they belong to.
 *
 * The header doubles as the drag handle when the caller makes it draggable (a manual group
 * order): the header itself, not an added grip, so the row costs no width.
 */
import type { DragEvent as ReactDragEvent, ReactNode, Ref } from "react";
import { ChevronDownIcon, PinIcon } from "kubai-icons-react/line";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { LineIcon, S } from "@prismshadow/penguin-web/internal";

import { GROUP_HEAD_STICKY } from "./sticky-heads";
import { FadeMark } from "./list-motion";

/** The drag wiring `groupDragProps` hands a group's header. */
export interface GroupHeaderDrag {
  draggable?: boolean;
  onDragStart?: (e: ReactDragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: ReactDragEvent) => void;
  onDragLeave?: (e: ReactDragEvent) => void;
  onDrop?: (e: ReactDragEvent) => void;
}

/**
 * The group's rows, built only while the panel is mounted: the kit's `CollapsibleContent` keeps
 * them through its closing animation and drops them after, so the fold animates whole rows and a
 * closed group costs nothing.
 */
function GroupRows({ children }: { children: () => ReactNode }) {
  return children();
}

export function GroupBlock({
  ref,
  open,
  onToggle,
  icon,
  label,
  qualifier,
  count,
  title,
  pinned = false,
  actions,
  header,
  dropEdge = null,
  children,
}: {
  /** The group's root, for a caller that fades the whole group in and out. */
  ref?: Ref<HTMLDivElement>;
  open: boolean;
  onToggle: () => void;
  /** The leading visual: an avatar, or a line icon. */
  icon?: ReactNode;
  label: string;
  /** What tells this group from another of the same name (`[SSH: alias]`), never cut off. */
  qualifier?: string;
  count?: number;
  /** A tooltip that says what the label does not (a full path, an employee's organizations). */
  title?: string;
  /** Pinned groups sort first and say so on their header. */
  pinned?: boolean;
  /** The group's actions: icon buttons and its menu, after the label. */
  actions?: ReactNode;
  /** The header's drag wiring, under a manual group order. */
  header?: GroupHeaderDrag;
  /** Which edge of this group a drop would land on while a group drag hovers it. */
  dropEdge?: "above" | "below" | null;
  /** The rows, rendered only while the group is open (and while it closes). */
  children: () => ReactNode;
}) {
  const labelPart = (
    <SidebarGroupLabel
      render={<CollapsibleTrigger />}
      // Transparent: the head's own box below draws the one hover fill. The row's gap, so the
      // name starts where the rows' titles do after their avatar.
      className="min-w-0 flex-1 gap-2 group-hover/header:text-sidebar-accent-foreground"
    >
      {icon !== undefined && (
        <span aria-hidden className="flex shrink-0 items-center">
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate">{label}</span>
      {qualifier !== undefined && <span className="shrink-0">{qualifier}</span>}
      {/* In a narrow list the count goes first, so the name keeps its words. */}
      {count !== undefined && (
        <span className="shrink-0 tabular-nums @max-[17rem]/session-list:hidden">{count}</span>
      )}
      <FadeMark show={pinned} className="flex shrink-0 items-center">
        <LineIcon icon={PinIcon} box={12} />
        <span className="sr-only">{S.chat.pinnedSession}</span>
      </FadeMark>
      <LineIcon
        icon={ChevronDownIcon}
        box={14}
        className={cn("motion-chevron ms-auto", !open && "-rotate-90")}
      />
    </SidebarGroupLabel>
  );
  const draggable = header?.draggable === true;
  return (
    <Collapsible ref={ref} open={open} onOpenChange={() => onToggle()}>
      <SidebarGroup className="relative py-1">
        {dropEdge !== null && (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-primary",
              dropEdge === "above" ? "top-0" : "bottom-0",
            )}
          />
        )}
        {/* The sticky wrapper bleeds to the sidebar's edges for its rule, so the hover fill is
            the box inside it: the rows' box and radius, with the actions inside the fill. */}
        <div
          data-session-group-head
          className={cn(GROUP_HEAD_STICKY, draggable && "cursor-grab")}
          {...(draggable ? header : {})}
        >
          <div className="group/header flex min-w-0 items-center gap-1 rounded-md pe-1 transition-colors duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) hover:bg-sidebar-accent">
            {title !== undefined ? (
              <Tooltip>
                <TooltipTrigger render={labelPart} />
                {/* Below the head, over the first row: to its right it would cover the head's
                    own actions, which show on the same hover. */}
                <TooltipContent side="bottom" align="start" className="max-w-80 break-all">
                  {title}
                </TooltipContent>
              </Tooltip>
            ) : (
              labelPart
            )}
            {actions !== undefined && (
              <div className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/header:opacity-100 group-hover/header:opacity-100 has-aria-expanded:opacity-100 [@media(hover:none)]:opacity-100">
                {actions}
              </div>
            )}
          </div>
        </div>
        <CollapsibleContent>
          <SidebarGroupContent>
            <GroupRows>{children}</GroupRows>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}
