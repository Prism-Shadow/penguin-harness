"use client"

import { CheckIcon, ChevronRightIcon } from "lucide-react"
import * as React from "react"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { cn } from "../lib/utils"
import { holdFocus, useMenuFocus } from "../lib/menu-focus"
import { MenuHotkey, hotkeyProps, runMenuHotkey } from "../lib/menu-hotkey"
import { selectToClick, type MenuSelectHandler } from "../lib/menu-select"
import { closesWithPage, portalOfPage } from "../lib/page-overlays"
import { POPUP_COLLISION_PADDING, PopupAnchorReset, usePopupPlacement } from "./popover"

const MenuRoot = closesWithPage(MenuPrimitive.Root)
const PagePortal = portalOfPage(MenuPrimitive.Portal)

function DropdownMenu({ ...props }: MenuPrimitive.Root.Props) {
  return <MenuRoot data-slot="dropdown-menu" {...props} />
}

function DropdownMenuPortal({ ...props }: MenuPrimitive.Portal.Props) {
  return <PagePortal data-slot="dropdown-menu-portal" {...props} />
}

function DropdownMenuTrigger({ onMouseDown, ...props }: MenuPrimitive.Trigger.Props) {
  return (
    <MenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      onMouseDown={(event) => {
        holdFocus(event)
        onMouseDown?.(event)
      }}
      {...props}
    />
  )
}

function DropdownMenuContent({
  align = "start",
  alignOffset = 0,
  anchor,
  side = "bottom",
  sideOffset = 4,
  collisionPadding,
  fromKey = false,
  className,
  children,
  finalFocus,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<
    MenuPrimitive.Positioner.Props,
    "align" | "alignOffset" | "anchor" | "side" | "sideOffset" | "collisionPadding"
  > & {
    /** A key opened it through `open`: it stands on its first entry, as from its own button. */
    fromKey?: boolean
  }) {
  // A menu given its own anchor keeps it; otherwise inside a PopupAnchorProvider on a phone it
  // takes the provider's footprint (popover.tsx).
  const position = usePopupPlacement({ align, alignOffset, side }, collisionPadding)
  const focus = useMenuFocus(anchor === undefined, () => fromKey, finalFocus)
  const footprint = anchor === undefined ? position : undefined
  return (
    <PagePortal>
      <MenuPrimitive.Positioner
        // Over the toasts: a menu is what the person opened last.
        className="isolate z-60 outline-none"
        {...(footprint ? footprint.placement : { align, alignOffset, side })}
        sideOffset={sideOffset}
        collisionPadding={footprint ? footprint.collisionPadding : (collisionPadding ?? POPUP_COLLISION_PADDING)}
        anchor={anchor ?? footprint?.anchor}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          {...focus}
          onKeyDownCapture={runMenuHotkey}
          data-anchor-footprint={footprint?.footprint}
          className={cn(
            "pk-dropdown-menu-content pk-menu-target z-50 max-h-(--available-height) w-max max-w-(--available-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto outline-none data-closed:overflow-hidden",
            className
          )}
          {...props}
        >
          <PopupAnchorReset>{children}</PopupAnchorReset>
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </PagePortal>
  )
}

function DropdownMenuGroup({ ...props }: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: MenuPrimitive.GroupLabel.Props & {
  inset?: boolean
}) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn("pk-dropdown-menu-label", className)}
      {...props}
    />
  )
}

function DropdownMenuItem({
  onSelect,
  onClick,
  className,
  inset,
  variant = "default",
  hotkey,
  children,
  ...props
}: Omit<MenuPrimitive.Item.Props, "onSelect"> & {
  onSelect?: MenuSelectHandler
  inset?: boolean
  variant?: "default" | "destructive"
  /**
   * The key that runs this entry while the menu is open, shown at its end: a letter (`"r"`), or
   * `"backspace"` for removing. The same letter stands for the same verb in every menu. An app-wide
   * shortcut (⌘N) is not one of these: show it with `DropdownMenuShortcut`.
   */
  hotkey?: string
}) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "pk-dropdown-menu-item group/dropdown-menu-item relative flex cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      onClick={selectToClick(onSelect, onClick)}
      {...hotkeyProps(hotkey)}
      {...props}
    >
      {children}
      {hotkey && <MenuHotkey hotkey={hotkey} className="pk-dropdown-menu-shortcut" />}
    </MenuPrimitive.Item>
  )
}

function DropdownMenuSub({ ...props }: MenuPrimitive.SubmenuRoot.Props) {
  return <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean
}) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        "pk-dropdown-menu-sub-trigger flex cursor-default items-center outline-hidden select-none data-popup-open:bg-accent data-popup-open:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="pk-rtl-flip ml-auto" />
    </MenuPrimitive.SubmenuTrigger>
  )
}

function DropdownMenuSubContent({
  align = "start",
  alignOffset = -3,
  side = "right",
  sideOffset = 0,
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      data-slot="dropdown-menu-sub-content"
      className={cn(
        "pk-dropdown-menu-sub-content pk-menu-target w-auto min-w-24",
        className
      )}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({
  onSelect,
  onClick,
  className,
  children,
  checked,
  inset,
  ...props
}: Omit<MenuPrimitive.CheckboxItem.Props, "onSelect"> & {
  onSelect?: MenuSelectHandler
  inset?: boolean
}) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset}
      className={cn(
        "pk-dropdown-menu-checkbox-item relative flex cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      checked={checked}
      onClick={selectToClick(onSelect, onClick)}
      {...props}
    >
      <span
        className="pk-dropdown-menu-item-indicator pointer-events-none"
        data-slot="dropdown-menu-checkbox-item-indicator"
      >
        <MenuPrimitive.CheckboxItemIndicator>
          <CheckIcon />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </MenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup({ ...props }: MenuPrimitive.RadioGroup.Props) {
  return (
    <MenuPrimitive.RadioGroup
      data-slot="dropdown-menu-radio-group"
      {...props}
    />
  )
}

function DropdownMenuRadioItem({
  onSelect,
  onClick,
  className,
  children,
  inset,
  ...props
}: Omit<MenuPrimitive.RadioItem.Props, "onSelect"> & {
  onSelect?: MenuSelectHandler
  inset?: boolean
}) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      className={cn(
        "pk-dropdown-menu-radio-item relative flex cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      onClick={selectToClick(onSelect, onClick)}
      {...props}
    >
      <span
        className="pk-dropdown-menu-item-indicator pointer-events-none"
        data-slot="dropdown-menu-radio-item-indicator"
      >
        <MenuPrimitive.RadioItemIndicator>
          <CheckIcon />
        </MenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </MenuPrimitive.RadioItem>
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: MenuPrimitive.Separator.Props) {
  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("pk-dropdown-menu-separator", className)}
      {...props}
    />
  )
}

function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn("pk-dropdown-menu-shortcut", className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
