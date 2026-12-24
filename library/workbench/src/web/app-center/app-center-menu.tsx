/**
 * The App Center's one context menu, for every card, folder and empty stretch of the page: which
 * rows it holds is decided by what is under it as it opens (`rowsFor`), so a card sets up nothing
 * of its own and a page of any size has one menu. It opens with a right-click, with Shift+F10 or
 * the ContextMenu key on the focused card, and with a long press on touch; where `rowsFor` has
 * nothing to say it does not open.
 *
 * A long press that opened the menu does not also open the card: the click that press ends in is
 * swallowed.
 */
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@prismshadow/penguin-kit";

export interface MenuRows {
  /** What the menu is of, for a reader who cannot see where it opened. */
  label: string;
  rows: ReactNode;
}

export function AppCenterMenu({
  rowsFor,
  finalFocus,
  children,
  onPointerDown,
  ...area
}: Omit<ComponentProps<"div">, "ref"> & {
  ref?: ComponentProps<typeof ContextMenuTrigger>["ref"];
  /** The menu for a press on `target`; null for none. Asked again while the menu is open. */
  rowsFor: (target: Element) => MenuRows | null;
  /** Where the focus goes as the closed menu leaves the page. */
  finalFocus: ComponentProps<typeof ContextMenuContent>["finalFocus"];
}) {
  const [target, setTarget] = useState<Element | null>(null);
  const pressing = useRef(false);
  const swallow = useRef(false);
  // What was pressed may be gone once a row has run: the closing menu keeps the rows it had.
  const last = useRef<MenuRows | null>(null);
  const menu = (last.current = (target && rowsFor(target)) ?? last.current);
  /** Whether a press on `element` has a menu; the open menu's rows are the newest such press's. */
  const aim = (element: EventTarget) => {
    const found = element instanceof Element && rowsFor(element) !== null;
    if (found) setTarget(element);
    return found;
  };
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open && pressing.current) swallow.current = true;
      }}
    >
      <ContextMenuTrigger
        {...area}
        popups
        onContextMenu={(event) => {
          if (!aim(event.target)) event.preventBaseUIHandler();
        }}
        onTouchStart={(event) => {
          if (!aim(event.target)) event.preventBaseUIHandler();
        }}
        onPointerDown={(event) => {
          swallow.current = false;
          pressing.current = event.button === 0;
          onPointerDown?.(event);
        }}
        onPointerUp={() => (pressing.current = false)}
        onPointerCancel={() => (pressing.current = false)}
        onClickCapture={(event) => {
          if (!swallow.current) return;
          swallow.current = false;
          event.stopPropagation();
          event.preventDefault();
        }}
      >
        {children}
      </ContextMenuTrigger>
      {menu && (
        <ContextMenuContent aria-label={menu.label} className="w-60" finalFocus={finalFocus}>
          {menu.rows}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}
