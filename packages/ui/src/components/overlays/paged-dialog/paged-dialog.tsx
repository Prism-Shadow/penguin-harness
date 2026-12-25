/**
 * PagedDialog: a large modal whose left rail switches sub-pages — the shared shell for multi-page
 * settings surfaces (Settings and Project settings). The rail and the pane heading stay put and
 * only the pane scrolls, so a long page never carries the rail away with it. Purely
 * presentational: the caller owns which pages exist, which one is active, and what the pane
 * renders; the shell draws the rail (a `NavList` of `NavRow`s, grouped, icon + label, solid-fill
 * active row — the sidebar's convention — and a page's count of what waits on it at the row's
 * end), the pane heading, and the close control.
 *
 * Built on Modal, so it inherits the portal, the Escape layer stack (nested dialogs and menus
 * close in visual order) and the bottom-sheet posture on narrow screens — where the rail folds
 * into a horizontal scroller above the pane and group headings are dropped along with the second
 * dimension (Tabs' convention).
 *
 * Opt-in `resizable`: the reader drags the left, right or bottom border (or the bottom-right
 * corner) to resize the dialog, which stays centred, and the size is remembered in browser storage
 * under the given key (see {@link useDialogResize}). On a narrow screen a resizable dialog fills
 * the screen instead and draws no handles.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { CloseButton } from "../../actions/close-button/close-button";
import { ICON_GAP } from "../../../icon-scale";
import { NavList, NavRow } from "../../navigation/nav-list/nav-list";
import { InfoPopover } from "../info-popover/info-popover";
import { Modal } from "../modal/modal";
import { DialogResizeHandles } from "./dialog-resize-handles";
import { useDialogResize } from "./use-dialog-resize";

export interface PagedDialogItem<K extends string> {
  key: K;
  label: string;
  /**
   * The rail's leading glyph: a registry path, drawn at the nav row's size as a decorative icon
   * (so a theme that tints decoration by glyph can), or a node the caller sized.
   */
  icon?: string | ReactNode;
  /**
   * The page's semantic explanation, disclosed by a "?" beside the pane heading. It belongs here
   * rather than at the top of the page body because the heading is the only title a page has — a
   * "?" inside the body would be a mark modifying nothing, and a paragraph there would be re-read
   * on every visit.
   */
  info?: ReactNode;
  /**
   * The pane heading's content when it says more than the label — a plugin page's icon before
   * its name and its version after it. `label` stays the rail's text and what the dialog names
   * the page by.
   */
  heading?: ReactNode;
  /** The rail row's trailing mark: a count of what waits on the page. */
  badge?: ReactNode;
  /** The rail row's accessible name when the badge adds to the label ("Module requests, 2 waiting"). */
  ariaLabel?: string;
}

export interface PagedDialogGroup<K extends string> {
  key: string;
  /** Rail heading; omitted entirely when the dialog has a single group (a lone heading implies a second). */
  label?: string;
  items: ReadonlyArray<PagedDialogItem<K>>;
}

/** Resizing by the borders; the size is remembered in browser storage under `storageKey`. */
export interface PagedDialogResizable {
  storageKey: string;
}

/** The dialog's sized box, by whether it can be resized: the default size is the same either way. */
const BOX_CLASS = {
  fixed: "flex h-[min(40rem,85vh)] flex-col sm:flex-row",
  // Full screen on a phone (the panel is a column and the box takes its height); at `sm` the box
  // carries the size the panel used to, so inline dimensions on it can replace it.
  resizable:
    "relative flex min-h-0 flex-1 flex-col sm:h-[min(40rem,85vh)] sm:w-[min(56rem,calc(100vw_-_2rem))] sm:flex-none sm:flex-row",
} as const;

export function PagedDialog<K extends string>({
  open,
  onClose,
  title,
  groups,
  active,
  onSelect,
  children,
  closeLabel,
  resizable,
}: {
  open: boolean;
  onClose: () => void;
  /** Dialog name for assistive tech; the visible heading is the active page's label. */
  title: string;
  groups: ReadonlyArray<PagedDialogGroup<K>>;
  active: K;
  onSelect: (key: K) => void;
  /** The active page's content. */
  children: ReactNode;
  /** The close cross's accessible name; defaults to the interface's word for "close". */
  closeLabel?: string;
  /** Let the reader resize the dialog by its borders, remembering the size under this key. */
  resizable?: PagedDialogResizable;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const resize = useDialogResize(resizable?.storageKey, open, boxRef);
  const showGroupHeadings = groups.length > 1;
  const activeItem = groups.flatMap((g) => g.items).find((item) => item.key === active);
  const activeLabel = activeItem?.label ?? title;
  const railRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const rail = railRef.current;
    const selected = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rail || !selected) return;
    // A direct link can open any page. Give its tab the dialog's initial focus without
    // scrolling the document or stealing focus from an editor that already claimed it.
    if (!rail.closest('[role="dialog"]')?.contains(document.activeElement)) {
      selected.focus({ preventScroll: true });
    }
    const reveal = () => {
      if (rail.scrollWidth <= rail.clientWidth) return;
      const strip = rail.getBoundingClientRect();
      const tab = selected.getBoundingClientRect();
      if (tab.left < strip.left || tab.right > strip.right) {
        rail.scrollLeft += (tab.left + tab.right - strip.left - strip.right) / 2;
      }
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(rail);
    observer.observe(selected);
    return () => observer.disconnect();
  }, [open, active]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      headerless
      bare
      {...(resizable === undefined
        ? { widthClass: "sm:max-w-4xl" }
        : { widthClass: "sm:h-auto sm:w-auto sm:max-w-none", fullScreenOnPhone: true })}
    >
      <div
        ref={boxRef}
        className={BOX_CLASS[resizable === undefined ? "fixed" : "resizable"]}
        style={resize.style}
      >
        {/* Rail: vertical on desktop, a horizontal scroller above the pane on narrow screens. */}
        <NavList
          ref={railRef}
          label={title}
          orientation="responsive"
          className="shrink-0 border-b border-line-muted p-2 sm:w-44 sm:overflow-y-auto sm:border-b-0 sm:border-r sm:p-3"
        >
          {groups.map((group) => (
            <div key={group.key} className="contents sm:mt-3 sm:block sm:first:mt-0">
              {showGroupHeadings && group.label !== undefined && (
                // ui-eyebrow: the group label's rung (size, weight, tracking and case are the
                // theme's); only the spacing and the ink are this rail's.
                <p className="ui-eyebrow hidden px-2.5 pb-1 text-fg-subtle sm:block">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => (
                <NavRow
                  key={item.key}
                  label={item.label}
                  tooltip={item.label}
                  glyph={item.icon}
                  {...(item.badge !== undefined ? { badge: item.badge } : {})}
                  {...(item.ariaLabel !== undefined ? { ariaLabel: item.ariaLabel } : {})}
                  active={item.key === active}
                  onClick={() => onSelect(item.key)}
                />
              ))}
            </div>
          ))}
        </NavList>

        {/* min-h-0: stacked under the rail on narrow screens, a flex item's automatic minimum
            height is its content's, so without it the pane outgrows the sheet and the body's
            own scroller never scrolls — the bottom of a long page is cut off out of reach. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4 sm:px-6 sm:pt-5">
            <h2 className={`flex min-w-0 items-center ${ICON_GAP.row} text-lg font-semibold`}>
              {activeItem?.heading ?? activeLabel}
              {activeItem?.info !== undefined && (
                <InfoPopover label={activeLabel}>{activeItem.info}</InfoPopover>
              )}
            </h2>
            <CloseButton onClose={onClose} label={closeLabel} />
          </div>
          {/* The pane is the dialog's one scroller for the page: the rail and the heading stay
              put while a long page scrolls under them. Its bottom padding is the distance
              PagedDialogFoot reaches back over; the two change together. */}
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3 sm:px-6 sm:pb-6">
            {children}
          </div>
        </div>
        <DialogResizeHandles resize={resize} />
      </div>
    </Modal>
  );
}

/**
 * A row held to the bottom edge of a PagedDialog's pane while the page scrolls beneath it: what
 * must stay in reach however long the page grows (a table's pager and its Save). It rests at the
 * end of the page once the page is scrolled there.
 *
 * A sticky box stops short of its scroller's padding, so the row reaches past the pane's bottom
 * padding (`pb-4`, `sm:pb-6`) and pads that back inside, so nothing scrolls through below it; the
 * negative margin gives the same space back where it rests. Its fill is the dialog's own, ruled
 * off from the page above it. The caller lays out what it holds.
 */
export function PagedDialogFoot({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`sticky -bottom-4 z-sticky-head -mb-4 border-t border-line-muted bg-overlay pt-2 pb-6 sm:-bottom-6 sm:-mb-6 sm:pb-8 ${className}`}
    >
      {children}
    </div>
  );
}
