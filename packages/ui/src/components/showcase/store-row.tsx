/**
 * The store list: an app store's list of things to install, one row each — the app's icon tile,
 * its name over one line of description and an optional small meta line, and exactly one action
 * at the row's end ("Install", "Open"). It is the in-app plugin market's default view; the cover
 * cards (`CoverCard` in a `ShowcaseGrid`) stay for the public catalog and for a reader who picks
 * them.
 *
 * - **The list** (`StoreList`) lays rows out in one column, or two side by side once two fit, and
 *   never three: a row reads across, and a third column would cut every description short.
 * - **A row** (`StoreRow`) opens what it names: the icon and the words are one button, the
 *   action stays outside it, since a button cannot hold another. A click anywhere else on the row
 *   opens it too. A hairline starts at the text and runs under the action, leaving the column
 *   of icons clear.
 * - **The words give way, the action never does.** Each line truncates to one line; a cut-off
 *   line shows whole on hover through the app's tooltip layer, which reads the line's own text.
 *   The caller keeps the action's width steady across its states (see `StoreRowAction`), so a
 *   row's text never moves when its action changes from Install to Open.
 *
 * `StoreRowSkeleton` stands in for a row while the list is read, in the same box.
 */
import type { HTMLAttributes, MouseEvent, ReactNode } from "react";
import { Button, type ButtonProps } from "../actions/button/button";
import { Skeleton } from "../feedback/skeleton/skeleton";

/** The rows of a store list: one column, or two once two rows fit side by side. */
export function StoreList({
  label,
  className = "",
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  /** The list's accessible name. */
  label: string;
}) {
  return (
    <div
      {...rest}
      role="list"
      aria-label={label}
      className={`grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(24rem,calc(50%-1rem))),1fr))] gap-x-6 gap-y-1 ${className}`}
    >
      {children}
    </div>
  );
}

export interface StoreRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** The app's icon tile, drawn by the caller at {@link STORE_ROW_ICON_PX}. */
  icon: ReactNode;
  /** The app's name. */
  title: string;
  /** One line saying what it does. */
  description: string;
  /** A small line under the description: version, who uses it, where it comes from. */
  meta?: ReactNode;
  /** The row's one action, at its end (a `StoreRowAction`, or a quiet word for a settled state). */
  action: ReactNode;
  /** Opens what the row names: its detail. */
  onOpen: () => void;
  /** The open button's accessible name, when it should say more than the title. */
  openLabel?: string;
}

/** The icon tile's edge in a store row, in px: big enough to read as the app itself. */
export const STORE_ROW_ICON_PX = 52;

/** Whether a click landed on a control inside the row, which keeps its own clicks. */
const onControl = (event: MouseEvent<HTMLElement>) =>
  (event.target as HTMLElement).closest("button, a, input, label, [role='menuitem']") !== null;

export function StoreRow({
  icon,
  title,
  description,
  meta,
  action,
  onOpen,
  openLabel,
  className = "",
  ...rest
}: StoreRowProps) {
  return (
    <div
      {...rest}
      role="listitem"
      className={`relative flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-3 transition-colors duration-[var(--ui-dur-fast)] hover:bg-surface-muted motion-reduce:transition-none ${className}`}
      onClick={(event) => {
        if (!onControl(event)) onOpen();
      }}
    >
      <button
        type="button"
        data-store-open=""
        className="flex min-w-0 flex-[1_1_9rem] items-center gap-3 text-left"
        {...(openLabel !== undefined ? { "aria-label": openLabel } : {})}
        onClick={onOpen}
      >
        <span className="flex shrink-0 items-center">{icon}</span>
        <span className="grid min-w-0 flex-1 grid-cols-1">
          <span className="truncate text-base leading-snug font-semibold text-fg">{title}</span>
          <span className="mt-0.5 truncate text-xs text-fg-muted">{description}</span>
          {meta !== undefined && meta !== null && meta !== false && (
            <span data-store-meta="" className="mt-0.5 truncate text-xs text-fg-subtle">
              {meta}
            </span>
          )}
        </span>
      </button>
      <div className="ms-auto flex shrink-0 items-center">{action}</div>
      {/* Skip the tile and its gap so the rule begins at the name. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-2 -bottom-0.5 h-px bg-line-muted"
        style={{ marginInlineStart: `calc(${STORE_ROW_ICON_PX}px + 3 * var(--ui-space-unit))` }}
      />
    </div>
  );
}

/**
 * A store row's action: one short word on the small rung, as wide as the widest word it takes
 * (`min-w-16`), so Install, Open and a step's few words all fit the same box.
 */
export function StoreRowAction({ className = "", ...props }: Omit<ButtonProps, "size">) {
  return (
    <Button
      variant="secondary"
      {...props}
      size="sm"
      className={`min-w-16 justify-center whitespace-nowrap ${className}`}
    />
  );
}

/** A row's settled state where it has nothing to do ("Installed"): quiet words in the action's box. */
export function StoreRowState({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex min-w-16 justify-center px-2.5 py-1 text-xs text-fg-muted">
      {children}
    </span>
  );
}

/** A row's placeholder while the list is read: the same box, nothing in it. */
export function StoreRowSkeleton() {
  return (
    <div role="presentation" aria-hidden className="flex items-center gap-3 px-2 py-3">
      <div className="shrink-0" style={{ width: STORE_ROW_ICON_PX, height: STORE_ROW_ICON_PX }}>
        <Skeleton className="size-full rounded-lg" />
      </div>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-1/4" />
      </div>
      <Skeleton className="h-6 w-16 shrink-0 rounded-control" />
    </div>
  );
}
