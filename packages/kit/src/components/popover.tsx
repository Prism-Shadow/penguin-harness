"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { initialFocusInPopover } from "../lib/focus"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/** What names a popover's popup: its PopoverTitle when it has one, else its trigger. */
interface PopoverNamingContext {
  triggerId: string | undefined
  titled: boolean
  setTriggerId: (id: string | undefined) => void
  setTitled: (titled: boolean) => void
}
const PopoverNaming = React.createContext<PopoverNamingContext | null>(null)

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  const [triggerId, setTriggerId] = React.useState<string>()
  const [titled, setTitled] = React.useState(false)
  const naming = React.useMemo(
    () => ({ triggerId, titled, setTriggerId, setTitled }),
    [triggerId, titled]
  )
  return (
    <PopoverNaming.Provider value={naming}>
      <PopoverPrimitive.Root data-slot="popover" {...props} />
    </PopoverNaming.Provider>
  )
}

function PopoverTrigger({ ref, ...props }: PopoverPrimitive.Trigger.Props) {
  const naming = React.useContext(PopoverNaming)
  const setTriggerId = naming?.setTriggerId
  const record = React.useCallback(
    (node: HTMLElement | null) => {
      if (node) setTriggerId?.(node.id || undefined)
    },
    [setTriggerId]
  )
  const composedRef = useComposedRefs(ref, record)
  return <PopoverPrimitive.Trigger ref={composedRef} data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 4,
  ref,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  const popupRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, popupRef)
  const naming = React.useContext(PopoverNaming)
  // A popup is a dialog and needs a name. A PopoverTitle names it (Base UI wires that); without
  // one, and without an aria-label, it takes its trigger's name, so a screen reader never
  // announces a bare "dialog".
  const fallbackName =
    props["aria-label"] === undefined &&
    props["aria-labelledby"] === undefined &&
    naming !== null &&
    !naming.titled &&
    naming.triggerId !== undefined
      ? { "aria-labelledby": naming.triggerId }
      : null
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          ref={composedRef}
          data-slot="popover-content"
          initialFocus={(openType) => initialFocusInPopover(popupRef.current, openType)}
          className={cn(
            "pk-popover-content z-50 w-72 origin-(--transform-origin) outline-hidden",
            className
          )}
          {...fallbackName}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("pk-popover-header", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  const setTitled = React.useContext(PopoverNaming)?.setTitled
  React.useLayoutEffect(() => {
    setTitled?.(true)
    return () => setTitled?.(false)
  }, [setTitled])
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn("pk-popover-title", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn("pk-popover-description", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
}
