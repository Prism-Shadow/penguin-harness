"use client"

import type * as React from "react"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { part, slotted, type Of } from "../lib/part"
import { cn } from "../lib/utils"
import { holdFocus, useMenuFocus } from "../lib/menu-focus"
import { runMenuHotkey } from "../lib/menu-hotkey"
import { menuCheckboxItem, menuItem, menuLabel, menuRadioItem, menuSubTrigger } from "../lib/menu-parts"
import { closesWithPage, portalOfPage } from "../lib/page-overlays"
import { POPUP_COLLISION_PADDING, PopupAnchorReset, usePopupPlacement } from "./popover"

const MenuRoot = closesWithPage(MenuPrimitive.Root)
const PagePortal = portalOfPage(MenuPrimitive.Portal)

const DropdownMenu: Of<MenuPrimitive.Root.Props> = slotted(MenuRoot, "dropdown-menu")
const DropdownMenuPortal: Of<MenuPrimitive.Portal.Props> = slotted(PagePortal, "dropdown-menu-portal")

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

const DropdownMenuGroup: Of<MenuPrimitive.Group.Props> = slotted(MenuPrimitive.Group, "dropdown-menu-group")

const DropdownMenuLabel = menuLabel("pk-dropdown-menu-label")

const DropdownMenuItem = menuItem("pk-dropdown-menu-item", "group/dropdown-menu-item", "pk-dropdown-menu-shortcut")

const DropdownMenuSub: Of<MenuPrimitive.SubmenuRoot.Props> = slotted(MenuPrimitive.SubmenuRoot, "dropdown-menu-sub")

const DropdownMenuSubTrigger = menuSubTrigger(
  "pk-dropdown-menu-sub-trigger",
  "data-popup-open:bg-accent data-popup-open:text-accent-foreground"
)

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

const DropdownMenuCheckboxItem = menuCheckboxItem("pk-dropdown-menu-checkbox-item", "data-disabled:opacity-50", {
  className: "pk-dropdown-menu-item-indicator pointer-events-none",
  "data-slot": "dropdown-menu-checkbox-item-indicator",
})

const DropdownMenuRadioGroup: Of<MenuPrimitive.RadioGroup.Props> = slotted(MenuPrimitive.RadioGroup, "dropdown-menu-radio-group")

const DropdownMenuRadioItem = menuRadioItem("pk-dropdown-menu-radio-item", "data-disabled:opacity-50", {
  className: "pk-dropdown-menu-item-indicator pointer-events-none",
  "data-slot": "dropdown-menu-radio-item-indicator",
})

const DropdownMenuSeparator: Of<MenuPrimitive.Separator.Props> = part(MenuPrimitive.Separator, "pk-dropdown-menu-separator")
const DropdownMenuShortcut = part("span", "pk-dropdown-menu-shortcut")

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
