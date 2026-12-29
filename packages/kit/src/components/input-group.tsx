"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { incrementFlag } from "../lib/dom-flag"
import { markFocus } from "../lib/focus-mark"
import { useComposedRefs } from "../lib/text"
import { FOR_A_FINGER } from "../lib/control-place"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { Input } from "./input"
import { Textarea } from "./textarea"

const HOST = ["input-group", "prompt-input-group", "search-input", "password-input"].map((slot) => `[data-slot="${slot}"]`).join(", ")

/** The group's flags as its children say them, for the first paint and for a page that never runs a script. */
function flagsOf(children: React.ReactNode) {
  const flags: Record<`data-${string}`, ""> = {}
  const visit = (node: React.ReactNode, direct: boolean): void => {
    if (Array.isArray(node)) return node.forEach((child) => visit(child, direct))
    if (!React.isValidElement<Record<string, unknown>>(node)) return
    const { type, props } = node
    if (type === React.Fragment) return visit(props.children as React.ReactNode, direct)
    if (direct) {
      const align = type === InputGroupAddon ? (props.align ?? "inline-start") : props["data-align"]
      if (type === InputGroupTextarea || type === "textarea") flags["data-has-textarea"] = ""
      else if (/^(inline|block)-(start|end)$/.test(`${align}`)) {
        flags[`data-has-${align}`] = ""
        if (`${align}`.startsWith("block")) flags["data-has-block"] = ""
      }
    }
    const isControl = type === InputGroupInput || type === InputGroupTextarea || props["data-slot"] === "input-group-control"
    if (isControl && props.disabled) flags["data-control-disabled"] = ""
    if (isInvalid(props)) flags["data-control-invalid"] = ""
    visit(props.children as React.ReactNode, false)
  }
  visit(children, true)
  return flags
}

const isInvalid = (props: Record<string, unknown>) => String(props["aria-invalid"]) === "true"

/**
 * The same flags from a control as it comes, also from inside a component of the caller's. `direct`: only
 * a group that is its parent hears that it is disabled.
 */
function useControlFlags(props: { disabled?: boolean; "aria-invalid"?: unknown }, direct: boolean) {
  const ref = React.useRef<HTMLElement>(null)
  const disabled = Boolean(props.disabled)
  const invalid = isInvalid(props)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || el.closest("[popover]")) return
    const host = el.closest<HTMLElement>(HOST)
    const parent = el.parentElement === host ? host : null
    const releases = [
      direct ? undefined : incrementFlag(parent, "data-has-textarea"),
      disabled ? incrementFlag(direct ? parent : host, "data-control-disabled") : undefined,
      invalid ? incrementFlag(host, "data-control-invalid") : undefined,
    ]
    return () => releases.forEach((release) => release?.())
  }, [disabled, invalid, direct])
  return ref
}

/**
 * `size="sm"` is the toolbar size: the height, radius and 13px text of a sm Button and a sm
 * SelectTrigger, so a row of the three sits on one line. `variant="plain"` has no edge, ground or
 * ring, for the search row of a panel over a rule; `lg` is its height.
 */
function InputGroup(
  allProps: React.ComponentProps<"div"> & {
    size?: "sm" | "default" | "lg"
    variant?: "default" | "plain"
    /** At least 40px under a finger. */
    touch?: boolean
  },
) {
  const { className, size = "default", variant = "default", touch, children, onFocusCapture, onBlurCapture, ...props } = allProps
  return (
    <div
      data-slot="input-group"
      data-size={size}
      data-variant={variant}
      {...flagsOf(children)}
      role="group"
      className={cn(
        "group/input-group pk-input-group relative flex w-full min-w-0 items-center outline-none data-[has-textarea]:h-auto",
        touch && FOR_A_FINGER,
        className
      )}
      onFocusCapture={(e) => {
        onFocusCapture?.(e)
        const target = e.target as Element
        if (
          target.getAttribute("data-slot") === "input-group-control" &&
          !target.closest("[popover]") &&
          target.closest(HOST) === e.currentTarget
        ) {
          markFocus(e.currentTarget, target, "data-control-focus-visible")
        }
      }}
      onBlurCapture={(e) => {
        onBlurCapture?.(e)
        const next = e.relatedTarget as Element | null
        if (
          !next ||
          !e.currentTarget.contains(next) ||
          next.getAttribute("data-slot") !== "input-group-control" ||
          Boolean(next.closest("[popover]"))
        ) {
          e.currentTarget.removeAttribute("data-control-focus-visible")
        }
      }}
      {...props}
    >
      {children}
    </div>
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

function InputGroupAddon(
  allProps: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>,
) {
  const { className, align = "inline-start", ref, ...props } = allProps
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  React.useLayoutEffect(() => {
    const group = localRef.current?.parentElement
    if (!group?.matches(HOST)) return
    const releases = [incrementFlag(group, `data-has-${align}`)]
    if (align?.startsWith("block")) releases.push(incrementFlag(group, "data-has-block"))
    return () => releases.forEach((release) => release())
  }, [align])
  return (
    <div
      ref={composedRef}
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={cn(inputGroupAddonVariants({ align }), className)}
      onClick={(e) => {
        // Not a click from a popup of the addon's controls, which React bubbles too. The selector skips
        // the hidden inputs of Select, Radio and Combobox.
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

function InputGroupButton(
  allProps: Omit<React.ComponentProps<typeof Button>, "size" | "type"> &
    VariantProps<typeof inputGroupButtonVariants> & {
      type?: "button" | "submit" | "reset"
    },
) {
  const { className, type = "button", variant = "ghost", size = "xs", ...props } = allProps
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

function InputGroupText(allProps: React.ComponentProps<"span">) {
  const { className, ...props } = allProps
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

function InputGroupInput({ className, ref, ...props }: React.ComponentProps<"input">) {
  const flags = useControlFlags(props, true)
  return (
    <Input
      ref={useComposedRefs<HTMLInputElement>(flags as React.RefObject<HTMLInputElement | null>, ref)}
      data-slot="input-group-control"
      className={cn("pk-input-group-input flex-1", className)}
      {...props}
    />
  )
}

function InputGroupTextarea({ className, ref, ...props }: React.ComponentProps<"textarea">) {
  const flags = useControlFlags(props, false)
  return (
    <Textarea
      ref={useComposedRefs<HTMLTextAreaElement>(flags as React.RefObject<HTMLTextAreaElement | null>, ref)}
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
