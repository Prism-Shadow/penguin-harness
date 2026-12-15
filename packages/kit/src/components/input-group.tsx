"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { Input } from "./input"
import { Textarea } from "./textarea"

/**
 * `size="sm"` is the toolbar size: the height, radius and 13px text of a sm Button and a sm
 * SelectTrigger, so a row of the three sits on one line.
 */
function InputGroup({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"div"> & {
  size?: "sm" | "default"
}) {
  return (
    <div
      data-slot="input-group"
      data-size={size}
      role="group"
      className={cn(
        "group/input-group pk-input-group relative flex w-full min-w-0 items-center outline-none has-[>textarea]:h-auto",
        className
      )}
      {...props}
    />
  )
}

const inputGroupAddonVariants = cva(
  "pk-input-group-addon flex cursor-text items-center justify-center select-none",
  {
    variants: {
      align: {
        "inline-start": "pk-input-group-addon-align-inline-start order-first",
        "inline-end": "pk-input-group-addon-align-inline-end order-last",
        "block-start":
          "pk-input-group-addon-align-block-start order-first w-full justify-start",
        "block-end":
          "pk-input-group-addon-align-block-end order-last w-full justify-start",
      },
    },
    defaultVariants: {
      align: "inline-start",
    },
  }
)

function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={cn(inputGroupAddonVariants({ align }), className)}
      onClick={(e) => {
        // Only a click in the addon's own DOM focuses the field: React also bubbles clicks from
        // portalled popups opened by the addon's controls. The selector skips the hidden form
        // inputs of Select, Radio and Combobox, which hand focus on to their trigger.
        const target = e.target as HTMLElement
        if (!e.currentTarget.contains(target) || target.closest("button")) {
          return
        }
        e.currentTarget.parentElement
          ?.querySelector<HTMLElement>('input:not([type=hidden]):not([tabindex="-1"]):not([aria-hidden=true])')
          ?.focus()
      }}
      {...props}
    />
  )
}

const inputGroupButtonVariants = cva(
  "pk-input-group-button flex items-center shadow-none",
  {
    variants: {
      size: {
        xs: "pk-input-group-button-size-xs",
        sm: "pk-input-group-button-size-sm",
        "icon-xs": "pk-input-group-button-size-icon-xs",
        "icon-sm": "pk-input-group-button-size-icon-sm",
      },
    },
    defaultVariants: {
      size: "xs",
    },
  }
)

function InputGroupButton({
  className,
  type = "button",
  variant = "ghost",
  size = "xs",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "type"> &
  VariantProps<typeof inputGroupButtonVariants> & {
    type?: "button" | "submit" | "reset"
  }) {
  return (
    <Button
      type={type}
      data-size={size}
      variant={variant}
      className={cn(inputGroupButtonVariants({ size }), className)}
      {...props}
    />
  )
}

function InputGroupText({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "pk-input-group-text flex items-center [&_svg]:pointer-events-none",
        className
      )}
      {...props}
    />
  )
}

function InputGroupInput({
  className,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <Input
      data-slot="input-group-control"
      className={cn("pk-input-group-input flex-1", className)}
      {...props}
    />
  )
}

function InputGroupTextarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  return (
    <Textarea
      data-slot="input-group-control"
      className={cn("pk-input-group-textarea flex-1 resize-none", className)}
      {...props}
    />
  )
}

export {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupInput,
  InputGroupTextarea,
  inputGroupAddonVariants,
  inputGroupButtonVariants,
}
