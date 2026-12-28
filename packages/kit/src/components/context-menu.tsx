"use client"

import { CheckIcon, ChevronRightIcon } from "lucide-react"
import * as React from "react"
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu"
import { cn } from "../lib/utils"
import { holdFocus, useMenuFocus } from "../lib/menu-focus"
import { MenuHotkey, hotkeyProps, runMenuHotkey } from "../lib/menu-hotkey"
import { selectToClick, type MenuSelectHandler } from "../lib/menu-select"
import { closesWithPage, portalOfPage } from "../lib/page-overlays"
import { POPUP_COLLISION_PADDING } from "./popover"

/**
 * A right-click ends within this time of its press (Base UI's own bound between a click and a
 * press that is held to choose). On a Mac the press opens the menu and a release over an entry
 * runs it, so a click whose release slips a few pixels would run whatever stands there.
 */
const CLICK_MS = 500
let pressedAt = -CLICK_MS
/** The event the keyboard's way in sends, and whether it asked for the menu that opens. */
let asked: Event | null = null
let byKey = false

const MenuRoot = closesWithPage(ContextMenuPrimitive.Root)
const PagePortal = portalOfPage(ContextMenuPrimitive.Portal)

function ContextMenu({ ...props }: ContextMenuPrimitive.Root.Props) {
  return <MenuRoot data-slot="context-menu" {...props} />
}

function ContextMenuPortal({ ...props }: ContextMenuPrimitive.Portal.Props) {
  return (
    <PagePortal data-slot="context-menu-portal" {...props} />
  )
}

/**
 * The area that opens the menu on right-click or long-press. Base UI has no keyboard path, so the
 * kit adds the platform one: Shift+F10 or the ContextMenu key, pressed while focus is on the area
 * or inside it, opens the menu at the focused element. The area itself is not a tab stop; give it
 * `tabIndex={0}` when nothing inside it is focusable, and keep every action reachable another way
 * too (a toolbar or a "More" menu), as most people never find a context menu.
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

function ContextMenuGroup({ ...props }: ContextMenuPrimitive.Group.Props) {
  return (
    <ContextMenuPrimitive.Group data-slot="context-menu-group" {...props} />
  )
}

function ContextMenuLabel({
  className,
  inset,
  ...props
}: ContextMenuPrimitive.GroupLabel.Props & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.GroupLabel
      data-slot="context-menu-label"
      data-inset={inset}
      className={cn("pk-context-menu-label", className)}
      {...props}
    />
  )
}

function ContextMenuItem({
  onSelect,
  onClick,
  className,
  inset,
  variant = "default",
  hotkey,
  onMouseUp,
  children,
  ...props
}: Omit<ContextMenuPrimitive.Item.Props, "onSelect"> & {
  onSelect?: MenuSelectHandler
  inset?: boolean
  variant?: "default" | "destructive"
  /**
   * The key that runs this entry while the menu is open, shown at its end: a letter (`"r"`), or
   * `"backspace"` for removing. The same letter stands for the same verb in every menu. An app-wide
   * shortcut (⌘N) is not one of these: show it with `ContextMenuShortcut`.
   */
  hotkey?: string
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "pk-context-menu-item group/context-menu-item relative flex cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      onClick={selectToClick(onSelect, onClick)}
      onMouseUp={(event) => {
        if (event.button === 2 && event.timeStamp - pressedAt < CLICK_MS) event.preventBaseUIHandler()
        onMouseUp?.(event)
      }}
      {...hotkeyProps(hotkey)}
      {...props}
    >
      {children}
      {hotkey && <MenuHotkey hotkey={hotkey} className="pk-context-menu-shortcut" />}
    </ContextMenuPrimitive.Item>
  )
}

function ContextMenuSub({ ...props }: ContextMenuPrimitive.SubmenuRoot.Props) {
  return (
    <ContextMenuPrimitive.SubmenuRoot data-slot="context-menu-sub" {...props} />
  )
}

function ContextMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: ContextMenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.SubmenuTrigger
      data-slot="context-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        "pk-context-menu-sub-trigger flex cursor-default items-center outline-hidden select-none [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="pk-rtl-flip ml-auto" />
    </ContextMenuPrimitive.SubmenuTrigger>
  )
}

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

function ContextMenuCheckboxItem({
  onSelect,
  onClick,
  className,
  children,
  checked,
  inset,
  ...props
}: Omit<ContextMenuPrimitive.CheckboxItem.Props, "onSelect"> & {
  onSelect?: MenuSelectHandler
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      data-inset={inset}
      className={cn(
        "pk-context-menu-checkbox-item relative flex cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      checked={checked}
      onClick={selectToClick(onSelect, onClick)}
      {...props}
    >
      <span className="pk-context-menu-item-indicator pointer-events-none">
        <ContextMenuPrimitive.CheckboxItemIndicator>
          <CheckIcon />
        </ContextMenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}

function ContextMenuRadioGroup({
  ...props
}: ContextMenuPrimitive.RadioGroup.Props) {
  return (
    <ContextMenuPrimitive.RadioGroup
      data-slot="context-menu-radio-group"
      {...props}
    />
  )
}

function ContextMenuRadioItem({
  onSelect,
  onClick,
  className,
  children,
  inset,
  ...props
}: Omit<ContextMenuPrimitive.RadioItem.Props, "onSelect"> & {
  onSelect?: MenuSelectHandler
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot="context-menu-radio-item"
      data-inset={inset}
      className={cn(
        "pk-context-menu-radio-item relative flex cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      onClick={selectToClick(onSelect, onClick)}
      {...props}
    >
      <span className="pk-context-menu-item-indicator pointer-events-none">
        <ContextMenuPrimitive.RadioItemIndicator>
          <CheckIcon />
        </ContextMenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}

function ContextMenuSeparator({
  className,
  ...props
}: ContextMenuPrimitive.Separator.Props) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn("pk-context-menu-separator", className)}
      {...props}
    />
  )
}

function ContextMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn("pk-context-menu-shortcut", className)}
      {...props}
    />
  )
}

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
