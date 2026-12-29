"use client"

import type * as React from "react"
import { Menubar as MenubarPrimitive } from "@base-ui/react/menubar"
import { menuCheckboxItem, menuRadioItem } from "../lib/menu-parts"
import { part, slotted } from "../lib/part"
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

const Menubar = part<MenubarPrimitive.Props>(MenubarPrimitive, "pk-menubar", "flex items-center")
const MenubarMenu = slotted<React.ComponentProps<typeof DropdownMenu>>(DropdownMenu, "menubar-menu")
const MenubarGroup = slotted<React.ComponentProps<typeof DropdownMenuGroup>>(DropdownMenuGroup, "menubar-group")
const MenubarPortal = slotted<React.ComponentProps<typeof DropdownMenuPortal>>(DropdownMenuPortal, "menubar-portal")
const MenubarTrigger = part<React.ComponentProps<typeof DropdownMenuTrigger>>(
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

const MenubarItem = part<React.ComponentProps<typeof DropdownMenuItem>>(DropdownMenuItem, "pk-menubar-item", "group/menubar-item")

const MenubarCheckboxItem = menuCheckboxItem("pk-menubar-checkbox-item", "data-disabled:opacity-50", {
  className: "pk-menubar-checkbox-item-indicator pointer-events-none absolute flex items-center justify-center",
})

const MenubarRadioGroup = slotted<React.ComponentProps<typeof DropdownMenuRadioGroup>>(DropdownMenuRadioGroup, "menubar-radio-group")

const MenubarRadioItem = menuRadioItem("pk-menubar-radio-item", "", {
  className: "pk-menubar-radio-item-indicator pointer-events-none absolute flex items-center justify-center",
})

const MenubarLabel = part<React.ComponentProps<typeof DropdownMenuLabel>>(DropdownMenuLabel, "pk-menubar-label")

const MenubarSeparator = part<React.ComponentProps<typeof DropdownMenuSeparator>>(DropdownMenuSeparator, "pk-menubar-separator", "-mx-1 my-1 h-px")
const MenubarShortcut = part<React.ComponentProps<typeof DropdownMenuShortcut>>(DropdownMenuShortcut, "pk-menubar-shortcut", "ml-auto")
const MenubarSub = slotted<React.ComponentProps<typeof DropdownMenuSub>>(DropdownMenuSub, "menubar-sub")

const MenubarSubTrigger = part<React.ComponentProps<typeof DropdownMenuSubTrigger>>(DropdownMenuSubTrigger, "pk-menubar-sub-trigger")

const MenubarSubContent = part<React.ComponentProps<typeof DropdownMenuSubContent>>(DropdownMenuSubContent, "pk-menubar-sub-content", "pk-menu-target")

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
