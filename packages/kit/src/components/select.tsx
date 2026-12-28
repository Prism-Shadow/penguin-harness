"use client"

import { CheckIcon, ChevronDownIcon, ChevronsUpDownIcon, ChevronUpIcon } from "lucide-react"
import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { useFollowed } from "../lib/controlled"
import { closesWithPage, closingPopupOfPage, portalOfPage } from "../lib/page-overlays"
import { goalOf, useCloseFocus } from "../lib/return-focus"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { PopupAnchorReset, usePopupPlacement } from "./popover"

const SelectRoot = closesWithPage(SelectPrimitive.Root)
function Select<Value, Multiple extends boolean | undefined = false>(props: SelectPrimitive.Root.Props<Value, Multiple>) {
  return <SelectRoot {...useFollowed(props, "value", props.multiple ? [] : null)} />
}
const PagePortal = portalOfPage(SelectPrimitive.Portal)
const PagePopup = closingPopupOfPage(SelectPrimitive.Popup)

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("pk-select-group", className)}
      {...props}
    />
  )
}

function SelectValue({ className, ref, ...props }: SelectPrimitive.Value.Props) {
  // The value is one line ending in an ellipsis; while it is cut, it carries its full text as a
  // title, unless the caller passed one.
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <SelectPrimitive.Value
      ref={composedRef}
      data-slot="select-value"
      className={cn("pk-select-value", className)}
      {...props}
    />
  )
}

/**
 * `variant="plain"`: a settings row's trigger, no edge, the value and ⌃⌄ at the end. `wrap`: a value
 * too long for its room takes more lines instead of an ellipsis, for values told apart by their end.
 */
function SelectTrigger({
  className,
  size = "default",
  variant = "default",
  wrap = false,
  children,
  ...props
}: SelectPrimitive.Trigger.Props & {
  size?: "sm" | "default"
  wrap?: boolean
  variant?: "default" | "plain"
}) {
  const Icon = variant === "plain" ? ChevronsUpDownIcon : ChevronDownIcon
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      data-variant={variant}
      className={cn(
        "pk-select-trigger flex items-center outline-none disabled:cursor-not-allowed disabled:opacity-50 *:data-[slot=select-value]:min-w-0 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        wrap
          ? "h-auto min-h-8 min-w-0 text-start wrap-anywhere data-[size=sm]:min-h-7"
          : "whitespace-nowrap *:data-[slot=select-value]:truncate",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        render={
          <Icon className="pk-select-trigger-icon pointer-events-none" />
        }
      />
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  alignItemWithTrigger: alignItemWithTriggerProp = true,
  collisionPadding,
  finalFocus,
  ref,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger" | "collisionPadding"
  >) {
  // Inside a PopupAnchorProvider on a phone the list takes the provider's footprint (popover.tsx)
  // and opens beside it, not over its trigger.
  const position = usePopupPlacement({ align, alignOffset, side }, collisionPadding)
  const alignItemWithTrigger = position.footprint === undefined && alignItemWithTriggerProp
  const popupRef = React.useRef<HTMLDivElement>(null)
  const focus = useCloseFocus(popupRef, (by) => goalOf(finalFocus, by))
  return (
    <PagePortal>
      <SelectPrimitive.Positioner
        {...position.placement}
        sideOffset={sideOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        collisionPadding={position.collisionPadding}
        anchor={position.anchor}
        // Over the toasts: a list is what the person opened last.
        className="isolate z-60"
      >
        {/* A list aligned over its trigger only fades: scaling or sliding it would move the
            selected item away from the trigger it sits on. The fade is effects.fast (153ms,
            most of it in the first 50ms) both ways, so the trigger's value and the selected
            item are not both visible through each other for long. Base UI lines the item's text up with the
            trigger's value: 1px of popup padding matches the trigger's border, so the popup's
            edge covers the trigger's instead of leaving a 1px sliver beside it. The List is
            the scroller; its scroll padding (MARK: Select) keeps options clear of the arrows. */}
        <PagePopup
          ref={useComposedRefs(ref, popupRef)}
          data-slot="select-content"
          data-align-trigger={alignItemWithTrigger}
          data-anchor-footprint={position.footprint}
          className={cn(
            "pk-select-content pk-menu-target relative isolate z-60 max-h-(--available-height) w-max max-w-(--available-width) min-w-[max(var(--anchor-width),--spacing(36))] origin-(--transform-origin) overflow-x-hidden overflow-y-auto data-[align-trigger=true]:[--motion-from-scale:1]",
            className
          )}
          {...focus}
          {...props}
        >
          <SelectScrollUpButton />
          <SelectPrimitive.List className="pk-select-list p-1 has-[>[data-slot=select-group]]:p-0">
            <PopupAnchorReset>{children}</PopupAnchorReset>
          </SelectPrimitive.List>
          <SelectScrollDownButton />
        </PagePopup>
      </SelectPrimitive.Positioner>
    </PagePortal>
  )
}

function SelectLabel({
  className,
  ...props
}: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("pk-select-label", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  ...props
}: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "pk-select-item relative flex w-full cursor-default items-center outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="pk-select-item-text min-w-0 flex-1 wrap-break-word">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        render={<span className="pk-select-item-indicator" />}
      >
        <CheckIcon className="pk-select-item-indicator-icon pointer-events-none" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: SelectPrimitive.Separator.Props) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pk-select-separator pointer-events-none", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn("pk-select-scroll-up-button inset-x-0 top-0", className)}
      {...props}
    >
      <ChevronUpIcon />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn("pk-select-scroll-down-button inset-x-0 bottom-0", className)}
      {...props}
    >
      <ChevronDownIcon />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
