/**
 * Compound DropdownMenu family (`DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`,
 * `DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuRadioItem`,
 * `DropdownMenuSeparator`, `DropdownMenuLabel`).
 *
 * Delegates directly to `Dropdown` and `Menu` / `MenuItem` / `MenuRadioItem` / `MenuSeparator` /
 * `MenuLabel`, preserving the Esc-layer stack, viewport clamping and auto-flip, pointer context
 * menu anchoring (`anchorRect` + `anchorOwner`), and keyboard arrow navigation.
 */
import { cloneElement, isValidElement, useCallback, useState } from "react";
import type {
  AriaAttributes,
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  ReactElement,
  ReactNode,
  RefObject,
} from "react";
import { Dropdown } from "../components/overlays/dropdown/dropdown";
import type { DropdownPortal } from "../components/overlays/dropdown/dropdown";
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuRadioItem,
  MenuSeparator,
} from "../components/overlays/menu/menu";
import type {
  MenuDensity,
  MenuItemProps,
  MenuRadioItemProps,
} from "../components/overlays/menu/menu";
import type { AnchorRect } from "../components/overlays/portal-panel/context-menu";
import { flattenChildren } from "./children";

export interface DropdownMenuTriggerProps {
  children?: ReactNode;
}

export function DropdownMenuTrigger({ children }: DropdownMenuTriggerProps) {
  return <>{children}</>;
}

export interface DropdownMenuContentProps {
  children?: ReactNode;
  /** Accessible menu name (`aria-label` on `role="menu"`), ignored when `bare` is true. */
  label?: string;
  /** Row density inside the menu (`"md"` default, `"sm"` for dense row/context menus). */
  density?: MenuDensity;
  /** Extra classes on the inner `role="menu"` container. */
  menuListClassName?: string;
  /** Panel positioning/width classes passed to `Dropdown`'s `menuClass`. */
  menuClass?: string;
  /** Alias for `menuClass` when styling the floating panel box. */
  className?: string;
  /** Inline style overrides on the floating panel. */
  menuStyle?: CSSProperties;
  /**
   * Render via body portal at fixed viewport coordinates. Pass `true` to derive `{ direction, align }`
   * from `side` and `align`, or pass a `{ direction, align }` `DropdownPortal` object directly.
   * When omitted, `align` or `side` alone stays in-flow unless `portal` is set, matching `Dropdown`.
   */
  portal?: boolean | DropdownPortal;
  align?: "start" | "end" | "left" | "right";
  side?: "bottom" | "top" | "down" | "up";
  /** Render children directly inside the floating panel without wrapping in `<Menu role="menu">`. */
  bare?: boolean;
}

export function DropdownMenuContent({ children }: DropdownMenuContentProps) {
  return <>{children}</>;
}

export interface DropdownMenuProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Alias for `onOpenChange` matching legacy `Dropdown`'s `setOpen`. */
  setOpen?: (open: boolean) => void;
  className?: string;
  anchorRect?: AnchorRect | null;
  anchorElement?: RefObject<HTMLElement | null>;
  anchorOwner?: () => HTMLElement | null;
  returnFocus?: () => HTMLElement | null;
  onEscape?: () => void;
  focusOnOpen?: boolean;
  children?: ReactNode;
}

function resolvePortal(
  portal: boolean | DropdownPortal | undefined,
  side: DropdownMenuContentProps["side"],
  align: DropdownMenuContentProps["align"],
): DropdownPortal | undefined {
  if (portal === undefined || portal === false) return undefined;
  if (typeof portal === "object") return portal;
  return {
    direction: side === "top" || side === "up" ? "up" : "down",
    align: align === "end" || align === "right" ? "right" : "left",
  };
}

interface TriggerChildProps {
  onClick?: (e: ReactMouseEvent<HTMLElement>) => void;
  expanded?: boolean;
  ariaHaspopup?: string;
  "aria-haspopup"?: AriaAttributes["aria-haspopup"];
  "aria-expanded"?: AriaAttributes["aria-expanded"];
}

export function DropdownMenu({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  setOpen: setOpenProp,
  className,
  anchorRect,
  anchorElement,
  anchorOwner,
  returnFocus,
  onEscape,
  focusOnOpen,
  children,
}: DropdownMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
      setOpenProp?.(next);
    },
    [controlledOpen, onOpenChange, setOpenProp],
  );

  let rawTriggerChildren: ReactNode = null;
  let hasTrigger = false;
  let contentProps: DropdownMenuContentProps | null = null;
  const fallbackChildren: ReactNode[] = [];

  for (const child of flattenChildren(children)) {
    if (isValidElement(child) && child.type === DropdownMenuTrigger) {
      hasTrigger = true;
      rawTriggerChildren = (child as ReactElement<DropdownMenuTriggerProps>).props.children;
    } else if (isValidElement(child) && child.type === DropdownMenuContent) {
      contentProps = (child as ReactElement<DropdownMenuContentProps>).props;
    } else {
      fallbackChildren.push(child);
    }
  }

  let triggerNode: ReactNode = rawTriggerChildren;
  if (hasTrigger) {
    const triggerItems = flattenChildren(rawTriggerChildren);
    if (triggerItems.length === 1 && isValidElement(triggerItems[0])) {
      const triggerEl = triggerItems[0] as ReactElement<TriggerChildProps>;
      const childProps = triggerEl.props;
      const shouldWireToggle = controlledOpen === undefined || childProps.onClick === undefined;
      const isMenuSurface = contentProps === null || !contentProps.bare;
      const injected: Partial<TriggerChildProps> = {};

      if (shouldWireToggle) {
        injected.onClick = (e: ReactMouseEvent<HTMLElement>) => {
          childProps.onClick?.(e);
          if (!e.defaultPrevented) {
            setOpen(!open);
          }
        };
      }
      if (
        isMenuSurface &&
        childProps["aria-haspopup"] === undefined &&
        childProps.ariaHaspopup === undefined
      ) {
        injected["aria-haspopup"] = "menu";
      }
      if (childProps["aria-expanded"] === undefined && childProps.expanded === undefined) {
        injected["aria-expanded"] = open;
      }

      if (Object.keys(injected).length > 0) {
        triggerNode = cloneElement(triggerEl, injected);
      }
    }
  }

  const portal = contentProps
    ? resolvePortal(contentProps.portal, contentProps.side, contentProps.align)
    : undefined;
  const menuClass = contentProps?.menuClass ?? contentProps?.className;
  const body =
    contentProps === null ? (
      fallbackChildren
    ) : contentProps.bare ? (
      contentProps.children
    ) : (
      <Menu
        label={contentProps.label}
        density={contentProps.density}
        className={contentProps.menuListClassName}
      >
        {contentProps.children}
      </Menu>
    );

  return (
    <Dropdown
      button={triggerNode}
      open={open}
      setOpen={setOpen}
      {...(menuClass !== undefined ? { menuClass } : {})}
      {...(contentProps?.menuStyle !== undefined ? { menuStyle: contentProps.menuStyle } : {})}
      {...(className !== undefined ? { className } : {})}
      {...(portal !== undefined ? { portal } : {})}
      {...(anchorRect !== undefined ? { anchorRect } : {})}
      {...(anchorElement !== undefined ? { anchorElement } : {})}
      {...(anchorOwner !== undefined ? { anchorOwner } : {})}
      {...(returnFocus !== undefined ? { returnFocus } : {})}
      {...(onEscape !== undefined ? { onEscape } : {})}
      {...(focusOnOpen !== undefined ? { focusOnOpen } : {})}
    >
      {body}
    </Dropdown>
  );
}

export interface DropdownMenuItemProps extends Omit<MenuItemProps, "label"> {
  label?: ReactNode;
  children?: ReactNode;
  /** Alias for `glyph`. */
  icon?: string | ReactNode;
  /** Standard shadcn destructive variant alias for `danger`. */
  variant?: "default" | "destructive";
}

export function DropdownMenuItem({
  label,
  children,
  glyph,
  icon,
  danger,
  variant,
  ...rest
}: DropdownMenuItemProps) {
  const resolvedGlyph = glyph ?? icon;
  return (
    <MenuItem
      {...rest}
      label={label ?? children}
      {...(resolvedGlyph !== undefined ? { glyph: resolvedGlyph } : {})}
      danger={danger ?? variant === "destructive"}
    />
  );
}

export interface DropdownMenuCheckboxItemProps extends Omit<DropdownMenuItemProps, "checked"> {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function DropdownMenuCheckboxItem({
  checked,
  onCheckedChange,
  onSelect,
  ...rest
}: DropdownMenuCheckboxItemProps) {
  return (
    <DropdownMenuItem
      {...rest}
      checked={checked}
      onSelect={() => {
        onCheckedChange?.(!checked);
        onSelect?.();
      }}
    />
  );
}

export interface DropdownMenuRadioItemProps extends Omit<MenuRadioItemProps, "label"> {
  label?: ReactNode;
  children?: ReactNode;
  icon?: string | ReactNode;
}

export function DropdownMenuRadioItem({
  label,
  children,
  glyph,
  icon,
  ...rest
}: DropdownMenuRadioItemProps) {
  const resolvedGlyph = glyph ?? icon;
  return (
    <MenuRadioItem
      {...rest}
      label={label ?? children}
      {...(resolvedGlyph !== undefined ? { glyph: resolvedGlyph } : {})}
    />
  );
}

export const DropdownMenuSeparator = MenuSeparator;
export const DropdownMenuLabel = MenuLabel;
/** Standalone `role="menu"` list container when composing inside `<DropdownMenuContent bare>` or custom surfaces. */
export const DropdownMenuList = Menu;
export type { AnchorRect, DropdownPortal, MenuDensity };
