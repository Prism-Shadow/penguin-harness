"use client"

import * as React from "react"
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu"
import { part, slotted, type Of } from "../lib/part"
import { cn } from "../lib/utils"
import { holdFocus, useMenuFocus } from "../lib/menu-focus"
import { runMenuHotkey } from "../lib/menu-hotkey"
import { menuCheckboxItem, menuItem, menuLabel, menuRadioItem, menuSubTrigger } from "../lib/menu-parts"
import { closesWithPage, portalOfPage } from "../lib/page-overlays"
import { POPUP_COLLISION_PADDING } from "./popover"

/**
 * A right-click ends within this time of its press. On a Mac the press opens the menu and a release
 * over an entry runs it, so a click whose release slips a few pixels would run whatever stands there.
 */
const CLICK_MS = 500
let pressedAt = -CLICK_MS
/** The event the keyboard's way in sends, and whether it asked for the menu that opens. */
let asked: Event | null = null
let byKey = false

const MenuRoot = closesWithPage(ContextMenuPrimitive.Root)
const PagePortal = portalOfPage(ContextMenuPrimitive.Portal)

const ContextMenu: Of<ContextMenuPrimitive.Root.Props> = slotted(MenuRoot, "context-menu")
const ContextMenuPortal: Of<ContextMenuPrimitive.Portal.Props> = slotted(PagePortal, "context-menu-portal")

/**
 * The area that opens the menu on right-click, long-press, Shift+F10 or the ContextMenu key (Base UI
 * has none for the keyboard). It is not a tab stop; give it `tabIndex={0}` when nothing inside it is
 * focusable, and keep every action reachable another way too: most people never find a context menu.
 */
function ContextMenuTrigger({
  className,
  popups = false,
  showsOpen = false,
  onContextMenu,
  onKeyDown,
  onMouseDown,
  onTouchStart,
  onTouchEnd,
  ...props
}: ContextMenuPrimitive.Trigger.Props & {
  /** The menu is also for what lies in the area's popups, such as the apps in an open folder. */
  popups?: boolean
  /** The area keeps a wash while its menu is open, also one that a "…" button in it opened. */
  showsOpen?: boolean
}) {
  const wasOpen = React.useRef(false)
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      className={cn(
        "pk-context-menu-trigger select-none",
        showsOpen &&
          "data-popup-open:bg-muted/50 has-[[aria-haspopup=menu][aria-expanded=true]]:bg-muted/50",
        className
      )}
      onMouseDown={(event) => {
        holdFocus(event)
        onMouseDown?.(event)
      }}
      onTouchStart={(event) => {
        wasOpen.current = event.currentTarget.hasAttribute("data-popup-open")
        onTouchStart?.(event)
      }}
      onTouchEnd={(event) => {
        // The finger that opened the menu lifts: without this it would tap the row under it too,
        // which closes the menu and opens the row.
        if (!wasOpen.current && event.currentTarget.hasAttribute("data-popup-open"))
          event.preventDefault()
        onTouchEnd?.(event)
      }}
      onContextMenu={(event) => {
        // A right-click in a popup opened from the area reaches it through React, not on the page.
        if (!popups && !event.currentTarget.contains(event.target as Node)) event.preventBaseUIHandler()
        pressedAt = event.timeStamp
        byKey = event.nativeEvent === asked
        onContextMenu?.(event)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event as never)
        if (event.defaultPrevented) return
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
        event.preventDefault()
        const target = event.target as HTMLElement
        const box = target.getBoundingClientRect()
        asked = new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: box.left + Math.min(box.width / 2, 16),
          clientY: box.top + Math.min(box.height / 2, 16),
        })
        target.dispatchEvent(asked)
      }}
      {...props}
    />
  )
}

function ContextMenuContent({
  className,
  align = "start",
  alignOffset = 4,
  side = "right",
  sideOffset = 0,
  collisionPadding,
  finalFocus,
  ...props
}: ContextMenuPrimitive.Popup.Props &
  Pick<
    ContextMenuPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding"
  >) {
  const focus = useMenuFocus(false, () => byKey, finalFocus)
  return (
    <PagePortal>
      <ContextMenuPrimitive.Positioner
        // Over the toasts: a menu is what the person opened last.
        className="isolate z-60 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding ?? POPUP_COLLISION_PADDING}
      >
        <ContextMenuPrimitive.Popup
          data-slot="context-menu-content"
          {...focus}
          onKeyDownCapture={runMenuHotkey}
          className={cn(
            "pk-context-menu-content pk-menu-target z-50 max-h-(--available-height) max-w-(--available-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto outline-none",
            className
          )}
          {...props}
        />
      </ContextMenuPrimitive.Positioner>
    </PagePortal>
  )
}

const ContextMenuGroup: Of<ContextMenuPrimitive.Group.Props> = slotted(ContextMenuPrimitive.Group, "context-menu-group")

const ContextMenuLabel = menuLabel("pk-context-menu-label")

const Entry = menuItem("pk-context-menu-item", "group/context-menu-item", "pk-context-menu-shortcut")

function ContextMenuItem({ onMouseUp, ...props }: React.ComponentProps<typeof Entry>) {
  return (
    <Entry
      onMouseUp={(event) => {
        if (event.button === 2 && event.timeStamp - pressedAt < CLICK_MS) event.preventBaseUIHandler()
        onMouseUp?.(event)
      }}
      {...props}
    />
  )
}

const ContextMenuSub: Of<ContextMenuPrimitive.SubmenuRoot.Props> = slotted(ContextMenuPrimitive.SubmenuRoot, "context-menu-sub")

const ContextMenuSubTrigger = menuSubTrigger("pk-context-menu-sub-trigger")

function ContextMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuContent>) {
  return (
    <ContextMenuContent
      data-slot="context-menu-sub-content"
      className={cn("pk-context-menu-sub-content", className)}
      side="right"
      {...props}
    />
  )
}

const MARK = { className: "pk-context-menu-item-indicator pointer-events-none" }
const ContextMenuCheckboxItem = menuCheckboxItem("pk-context-menu-checkbox-item", "data-disabled:opacity-50", MARK)

const ContextMenuRadioGroup: Of<ContextMenuPrimitive.RadioGroup.Props> = slotted(ContextMenuPrimitive.RadioGroup, "context-menu-radio-group")

const ContextMenuRadioItem = menuRadioItem("pk-context-menu-radio-item", "data-disabled:opacity-50", MARK)

const ContextMenuSeparator: Of<ContextMenuPrimitive.Separator.Props> = part(ContextMenuPrimitive.Separator, "pk-context-menu-separator")
const ContextMenuShortcut = part("span", "pk-context-menu-shortcut")

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuRadioItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuGroup,
  ContextMenuPortal,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuRadioGroup,
}
