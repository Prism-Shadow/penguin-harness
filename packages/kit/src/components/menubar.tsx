"use client"

import type * as React from "react"
import { Menubar as MenubarPrimitive } from "@base-ui/react/menubar"
import { menuCheckboxItem, menuRadioItem } from "../lib/menu-parts"
import { part, slotted, type Of } from "../lib/part"
import { cn } from "../lib/utils"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu"

const Menubar: Of<MenubarPrimitive.Props> = part(MenubarPrimitive, "pk-menubar", "flex items-center")
const MenubarMenu: Of<React.ComponentProps<typeof DropdownMenu>> = slotted(DropdownMenu, "menubar-menu")
const MenubarGroup: Of<React.ComponentProps<typeof DropdownMenuGroup>> = slotted(DropdownMenuGroup, "menubar-group")
const MenubarPortal: Of<React.ComponentProps<typeof DropdownMenuPortal>> = slotted(DropdownMenuPortal, "menubar-portal")
const MenubarTrigger: Of<React.ComponentProps<typeof DropdownMenuTrigger>> = part(
  DropdownMenuTrigger,
  "pk-menubar-trigger",
  "flex items-center outline-hidden select-none"
)

function MenubarContent({
  className,
  align = "start",
  alignOffset = -4,
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      data-slot="menubar-content"
      align={align}
      alignOffset={alignOffset}
      sideOffset={sideOffset}
      className={cn(
        "pk-menubar-content pk-menu-target",
        className
      )}
      {...props}
    />
  )
}

const MenubarItem: Of<React.ComponentProps<typeof DropdownMenuItem>> = part(DropdownMenuItem, "pk-menubar-item", "group/menubar-item")

const MenubarCheckboxItem = menuCheckboxItem("pk-menubar-checkbox-item", "data-disabled:opacity-50", {
  className: "pk-menubar-checkbox-item-indicator pointer-events-none absolute flex items-center justify-center",
})

const MenubarRadioGroup: Of<React.ComponentProps<typeof DropdownMenuRadioGroup>> = slotted(DropdownMenuRadioGroup, "menubar-radio-group")

const MenubarRadioItem = menuRadioItem("pk-menubar-radio-item", "", {
  className: "pk-menubar-radio-item-indicator pointer-events-none absolute flex items-center justify-center",
})

const MenubarLabel: Of<React.ComponentProps<typeof DropdownMenuLabel>> = part(DropdownMenuLabel, "pk-menubar-label")

const MenubarSeparator: Of<React.ComponentProps<typeof DropdownMenuSeparator>> = part(DropdownMenuSeparator, "pk-menubar-separator", "-mx-1 my-1 h-px")
const MenubarShortcut: Of<React.ComponentProps<typeof DropdownMenuShortcut>> = part(DropdownMenuShortcut, "pk-menubar-shortcut", "ml-auto")
const MenubarSub: Of<React.ComponentProps<typeof DropdownMenuSub>> = slotted(DropdownMenuSub, "menubar-sub")

const MenubarSubTrigger: Of<React.ComponentProps<typeof DropdownMenuSubTrigger>> = part(DropdownMenuSubTrigger, "pk-menubar-sub-trigger")

const MenubarSubContent: Of<React.ComponentProps<typeof DropdownMenuSubContent>> = part(DropdownMenuSubContent, "pk-menubar-sub-content", "pk-menu-target")

export {
  Menubar,
  MenubarPortal,
  MenubarMenu,
  MenubarTrigger,
  MenubarContent,
  MenubarGroup,
  MenubarSeparator,
  MenubarLabel,
  MenubarItem,
  MenubarShortcut,
  MenubarCheckboxItem,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSub,
  MenubarSubTrigger,
  MenubarSubContent,
}
