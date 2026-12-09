"use client"

import * as React from "react"
import { NumberField as NumberFieldPrimitive } from "@base-ui/react/number-field"
import { MinusIcon, PlusIcon } from "lucide-react"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"

/**
 * A number box with a minus and a plus, on Base UI's NumberField: the arrow keys step by `step`,
 * Shift by `largeStep`, Alt by `smallStep`; the buttons stop at `min` and `max`; the value is a
 * number (or `null` while empty) formatted with `format` (`Intl.NumberFormatOptions`).
 *
 * Without children it renders the standard row, `[−] [value] [+]`. Pass parts to rearrange it or
 * to add a `NumberInputUnit`.
 */
function NumberInput({
  className,
  children,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  placeholder,
  ...props
}: NumberFieldPrimitive.Root.Props & {
  /** Names the input of the default row. With parts, put it on `NumberInputInput`. */
  "aria-label"?: string
  "aria-labelledby"?: string
  /** The default row's placeholder. */
  placeholder?: string
}) {
  return (
    <NumberFieldPrimitive.Root
      data-slot="number-input"
      className={cn("pk-number-input flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    >
      {children ?? (
        <NumberInputGroup>
          <NumberInputDecrement />
          <NumberInputInput
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            placeholder={placeholder}
          />
          <NumberInputIncrement />
        </NumberInputGroup>
      )}
    </NumberFieldPrimitive.Root>
  )
}

function NumberInputGroup({ className, ...props }: NumberFieldPrimitive.Group.Props) {
  return (
    <NumberFieldPrimitive.Group
      data-slot="number-input-group"
      className={cn("pk-number-input-group flex w-full min-w-0 items-stretch", className)}
      {...props}
    />
  )
}

function NumberInputInput({ className, ...props }: NumberFieldPrimitive.Input.Props) {
  return (
    <NumberFieldPrimitive.Input
      data-slot="number-input-input"
      className={cn(
        "pk-number-input-input w-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed",
        className
      )}
      {...props}
    />
  )
}

function NumberInputDecrement({
  className,
  children,
  "aria-label": ariaLabel,
  ...props
}: NumberFieldPrimitive.Decrement.Props) {
  const t = useKitStrings()
  return (
    <NumberFieldPrimitive.Decrement
      data-slot="number-input-decrement"
      aria-label={ariaLabel ?? t.decrement}
      className={cn(
        "pk-number-input-button pk-number-input-decrement flex shrink-0 items-center justify-center outline-none select-none disabled:pointer-events-none [&_svg]:pointer-events-none",
        className
      )}
      {...props}
    >
      {children ?? <MinusIcon aria-hidden />}
    </NumberFieldPrimitive.Decrement>
  )
}

function NumberInputIncrement({
  className,
  children,
  "aria-label": ariaLabel,
  ...props
}: NumberFieldPrimitive.Increment.Props) {
  const t = useKitStrings()
  return (
    <NumberFieldPrimitive.Increment
      data-slot="number-input-increment"
      aria-label={ariaLabel ?? t.increment}
      className={cn(
        "pk-number-input-button pk-number-input-increment flex shrink-0 items-center justify-center outline-none select-none disabled:pointer-events-none [&_svg]:pointer-events-none",
        className
      )}
      {...props}
    >
      {children ?? <PlusIcon aria-hidden />}
    </NumberFieldPrimitive.Increment>
  )
}

/** A unit drawn inside the box after the value ("tokens", "MB"). Not part of the value. */
function NumberInputUnit({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="number-input-unit"
      className={cn("pk-number-input-unit flex shrink-0 items-center select-none", className)}
      {...props}
    />
  )
}

/** A label that changes the value when dragged sideways (Base UI's ScrubArea). */
function NumberInputScrubArea({ className, ...props }: NumberFieldPrimitive.ScrubArea.Props) {
  return (
    <NumberFieldPrimitive.ScrubArea
      data-slot="number-input-scrub-area"
      className={cn("pk-number-input-scrub-area w-fit cursor-ew-resize select-none", className)}
      {...props}
    />
  )
}

export {
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  NumberInputScrubArea,
  NumberInputUnit,
}
