"use client"

import { CheckIcon, ChevronDownIcon, XIcon } from "lucide-react"
import * as React from "react"
import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { useFollowed } from "../lib/controlled"
import { incrementFlag } from "../lib/dom-flag"
import { closesWithPage, closingPopupOfPage, portalOfPage } from "../lib/page-overlays"
import { goalOf, useCloseFocus } from "../lib/return-focus"
import { textOf, truncateText, useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { POPUP_COLLISION_PADDING, PopupAnchorReset, usePopupPlacement } from "./popover"

import { Button } from "./button"
import { useKitStrings } from "./kit-provider"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./input-group"

const ComboboxRoot = closesWithPage(ComboboxPrimitive.Root)
function Combobox<Value, Multiple extends boolean | undefined = false, Item = Value>(
  props: ComboboxPrimitive.Root.Props<Value, Multiple, Item>
) {
  return <ComboboxRoot {...useFollowed(props, "value", props.multiple ? [] : null)} />
}
const PagePortal = portalOfPage(ComboboxPrimitive.Portal)
const PagePopup = closingPopupOfPage(ComboboxPrimitive.Popup)

function ComboboxValue({ ...props }: ComboboxPrimitive.Value.Props) {
  return <ComboboxPrimitive.Value data-slot="combobox-value" {...props} />
}

function ComboboxTrigger({
  className,
  children,
  ...props
}: ComboboxPrimitive.Trigger.Props) {
  const t = useKitStrings()
  return (
    <ComboboxPrimitive.Trigger
      data-slot="combobox-trigger"
      // Icon-only (ComboboxInput's chevron): it needs a name of its own.
      aria-label={children == null ? t.showOptions : undefined}
      className={cn("pk-combobox-trigger", children != null && "pk-combobox-trigger-field", className)}
      {...props}
    >
      {children}
      <ChevronDownIcon className="pk-combobox-trigger-icon pointer-events-none" />
    </ComboboxPrimitive.Trigger>
  )
}

function ComboboxClear({ className, ref, ...props }: ComboboxPrimitive.Clear.Props) {
  const t = useKitStrings()
  const flagRef = React.useCallback((el: HTMLButtonElement | null) => {
    if (!el) return
    return incrementFlag(el.closest<HTMLElement>('[data-slot="input-group"]'), "data-has-combobox-clear")
  }, [])
  const composedRef = useComposedRefs(ref, flagRef)
  return (
    <ComboboxPrimitive.Clear
      ref={composedRef}
      data-slot="combobox-clear"
      aria-label={t.clear}
      render={<InputGroupButton variant="ghost" size="icon-xs" />}
      className={cn("pk-combobox-clear", className)}
      {...props}
    >
      <XIcon className="pk-combobox-clear-icon pointer-events-none" />
    </ComboboxPrimitive.Clear>
  )
}

function ComboboxInput({
  className,
  children,
  disabled = false,
  showTrigger = true,
  showClear = false,
  ...props
}: ComboboxPrimitive.Input.Props & {
  showTrigger?: boolean
  showClear?: boolean
}) {
  const insidePopup = React.useContext(ComboboxPopupContext)
  const group = <InputGroup className={cn("pk-combobox-input w-auto", className)} />
  // The field box (the group with the chevron) is the popup's anchor, so the list is as wide as the
  // field and starts at its edge: Base UI anchors to the registered input group. A search field
  // inside the popup stays a plain group; the popup is anchored to its trigger then.
  const Group = insidePopup ? InputGroupShell : ComboboxPrimitive.InputGroup
  return (
    <Group render={group}>
      <ComboboxPrimitive.Input
        render={<InputGroupInput disabled={disabled} />}
        {...props}
      />
      <InputGroupAddon align="inline-end">
        {showTrigger && (
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            render={<ComboboxTrigger />}
            data-slot="input-group-button"
            // The input opens the list with ArrowDown, so the chevron is for the pointer only
            // (APG combobox). Out of the tab order it is also not a focusable element inside the
            // subtree Base UI hides while the list is open.
            tabIndex={-1}
            className="group-data-[has-combobox-clear]/input-group:hidden data-pressed:bg-transparent"
            disabled={disabled}
          />
        )}
        {showClear && <ComboboxClear disabled={disabled} />}
      </InputGroupAddon>
      {children}
    </Group>
  )
}

/** True inside ComboboxContent: an input there is the popup's search field, not the anchor. */
const ComboboxPopupContext = React.createContext(false)

function InputGroupShell({ render, children }: { render: React.ReactElement; children?: React.ReactNode }) {
  return React.cloneElement(render, undefined, children)
}

function ComboboxContent({
  className,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  alignOffset = 0,
  anchor,
  collisionPadding,
  finalFocus,
  ref,
  ...props
}: ComboboxPrimitive.Popup.Props &
  Pick<
    ComboboxPrimitive.Positioner.Props,
    "side" | "align" | "sideOffset" | "alignOffset" | "anchor" | "collisionPadding"
  >) {
  // A list given its own anchor keeps it; otherwise inside a PopupAnchorProvider on a phone it
  // takes the provider's footprint (popover.tsx).
  const position = usePopupPlacement({ align, alignOffset, side }, collisionPadding)
  const footprint = anchor === undefined ? position : undefined
  const popupRef = React.useRef<HTMLDivElement>(null)
  // A list under its field never had the focus: there is nothing to give back.
  const focus = useCloseFocus(
    popupRef,
    (by) =>
      finalFocus === undefined ? !!popupRef.current?.contains(document.activeElement) : goalOf(finalFocus, by)
  )
  return (
    <PagePortal>
      <ComboboxPrimitive.Positioner
        {...(footprint ? footprint.placement : { align, alignOffset, side })}
        sideOffset={sideOffset}
        collisionPadding={footprint ? footprint.collisionPadding : (collisionPadding ?? POPUP_COLLISION_PADDING)}
        anchor={anchor ?? footprint?.anchor}
        // Over the toasts: a list is what the person opened last.
        className="isolate z-60"
      >
        <PagePopup
          ref={useComposedRefs(ref, popupRef)}
          data-slot="combobox-content"
          data-anchor-footprint={footprint?.footprint}
          data-chips={!!anchor}
          className={cn(
            "pk-combobox-content pk-menu-target group/combobox-content relative max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) data-[chips=true]:min-w-(--anchor-width)",
            className
          )}
          {...focus}
          {...props}
        >
          <ComboboxPopupContext.Provider value={true}>
            <PopupAnchorReset>{props.children}</PopupAnchorReset>
          </ComboboxPopupContext.Provider>
        </PagePopup>
      </ComboboxPrimitive.Positioner>
    </PagePortal>
  )
}

function ComboboxList({ className, ...props }: ComboboxPrimitive.List.Props) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={cn(
        "pk-combobox-list overflow-y-auto overscroll-contain",
        className
      )}
      {...props}
    />
  )
}

function ComboboxItem({
  className,
  children,
  ...props
}: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        "pk-combobox-item relative flex w-full cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {children}
      <ComboboxPrimitive.ItemIndicator
        render={<span className="pk-combobox-item-indicator" />}
      >
        <CheckIcon className="pk-combobox-item-indicator-icon pointer-events-none" />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  )
}

function ComboboxGroup({ className, ...props }: ComboboxPrimitive.Group.Props) {
  return (
    <ComboboxPrimitive.Group
      data-slot="combobox-group"
      className={cn("pk-combobox-group", className)}
      {...props}
    />
  )
}

function ComboboxLabel({
  className,
  ...props
}: ComboboxPrimitive.GroupLabel.Props) {
  return (
    <ComboboxPrimitive.GroupLabel
      data-slot="combobox-label"
      className={cn("pk-combobox-label", className)}
      {...props}
    />
  )
}

function ComboboxCollection({ ...props }: ComboboxPrimitive.Collection.Props) {
  return (
    <ComboboxPrimitive.Collection data-slot="combobox-collection" {...props} />
  )
}

function ComboboxEmpty({ className, ...props }: ComboboxPrimitive.Empty.Props) {
  return (
    <ComboboxPrimitive.Empty
      data-slot="combobox-empty"
      className={cn("pk-combobox-empty", className)}
      {...props}
    />
  )
}

function ComboboxSeparator({
  className,
  ...props
}: ComboboxPrimitive.Separator.Props) {
  return (
    <ComboboxPrimitive.Separator
      data-slot="combobox-separator"
      className={cn("pk-combobox-separator", className)}
      {...props}
    />
  )
}

function ComboboxChips({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof ComboboxPrimitive.Chips> &
  ComboboxPrimitive.Chips.Props) {
  return (
    <ComboboxPrimitive.Chips
      data-slot="combobox-chips"
      className={cn("pk-combobox-chips", className)}
      {...props}
    />
  )
}

function ComboboxChip({
  className,
  children,
  showRemove = true,
  ...props
}: ComboboxPrimitive.Chip.Props & {
  showRemove?: boolean
}) {
  const t = useKitStrings()
  const label = textOf(children)
  return (
    <ComboboxPrimitive.Chip
      data-slot="combobox-chip"
      className={cn(
        "pk-combobox-chip max-w-full min-w-0 has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50",
        className
      )}
      {...props}
    >
      {truncateText(children, undefined, { titled: props.title == null })}
      {showRemove && (
        <ComboboxPrimitive.ChipRemove
          render={<Button variant="ghost" size="icon-xs" />}
          className="pk-combobox-chip-remove"
          data-slot="combobox-chip-remove"
          aria-label={label ? t.removeItem.replace("{label}", () => label) : t.remove}
        >
          <XIcon className="pk-combobox-chip-indicator-icon pointer-events-none" />
        </ComboboxPrimitive.ChipRemove>
      )}
    </ComboboxPrimitive.Chip>
  )
}

function ComboboxChipsInput({
  className,
  ...props
}: ComboboxPrimitive.Input.Props) {
  return (
    <ComboboxPrimitive.Input
      data-slot="combobox-chip-input"
      className={cn(
        "pk-combobox-chip-input min-w-16 flex-1 outline-none",
        className
      )}
      {...props}
    />
  )
}

function useComboboxAnchor() {
  return React.useRef<HTMLDivElement | null>(null)
}

export {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxGroup,
  ComboboxLabel,
  ComboboxCollection,
  ComboboxEmpty,
  ComboboxSeparator,
  ComboboxChips,
  ComboboxChip,
  ComboboxChipsInput,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
  ComboboxClear,
}
