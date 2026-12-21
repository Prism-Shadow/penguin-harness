"use client"

import * as React from "react"
import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cva, type VariantProps } from "class-variance-authority"
import { useIndicator } from "../lib/indicator"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

const segmentedVariants = cva(
  "pk-segmented group/segmented inline-grid w-fit max-w-full auto-cols-[minmax(auto,1fr)] grid-flow-col items-stretch",
  {
    variants: {
      size: {
        default: "pk-segmented-size-default",
        sm: "pk-segmented-size-sm",
        lg: "pk-segmented-size-lg",
      },
    },
    defaultVariants: { size: "default" },
  }
)

const SegmentedContext = React.createContext<{ size: "default" | "sm" | "lg" }>({ size: "default" })

/**
 * A 2- to 5-way choice drawn as one control: the options sit in a well and the chosen one is a
 * raised chip that slides to the option chosen, by a click or the arrow keys. Exactly one option is on. Built on Base UI's RadioGroup: the group is one tab stop
 * that rests on the chosen option, and the arrow keys choose the next one. Options share the width
 * evenly while it allows; in a narrower row a label wraps between its words rather than pushing
 * the control past its container, and an option is never narrower than its longest word.
 */
function Segmented({
  className,
  size = "default",
  value,
  defaultValue,
  onValueChange,
  ref,
  children,
  ...props
}: Omit<RadioGroupPrimitive.Props<string>, "value" | "defaultValue" | "onValueChange"> &
  VariantProps<typeof segmentedVariants> & {
    value?: string
    defaultValue?: string
    onValueChange?: (value: string) => void
  }) {
  const ctx = React.useMemo(() => ({ size: size ?? "default" }), [size])
  const root = React.useRef<HTMLDivElement>(null)
  const fill = React.useRef<HTMLSpanElement>(null)
  useIndicator(root, fill, "[data-checked]")
  return (
    <SegmentedContext.Provider value={ctx}>
      <RadioGroupPrimitive<string>
        ref={useComposedRefs(ref, root)}
        data-slot="segmented"
        data-size={size}
        value={value}
        defaultValue={defaultValue}
        onValueChange={(next) => onValueChange?.(next)}
        className={cn(segmentedVariants({ size }), className)}
        {...props}
      >
        <span ref={fill} aria-hidden data-slot="segmented-indicator" className="pk-segmented-indicator" />
        {children}
      </RadioGroupPrimitive>
    </SegmentedContext.Provider>
  )
}

function SegmentedItem({ className, ...props }: RadioPrimitive.Root.Props<string>) {
  const { size } = React.useContext(SegmentedContext)
  return (
    <RadioPrimitive.Root
      data-slot="segmented-item"
      data-size={size}
      className={cn(
        "pk-segmented-item inline-flex items-center justify-center text-center text-pretty wrap-break-word outline-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    />
  )
}

export { Segmented, SegmentedItem, segmentedVariants }
