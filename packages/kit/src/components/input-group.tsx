"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { incrementFlag } from "../lib/dom-flag"
import { useComposedRefs } from "../lib/text"
import { FOR_A_FINGER } from "../lib/control-place"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { Input } from "./input"
import { Textarea } from "./textarea"

const INPUT_GROUP_SLOTS = ["input-group", "prompt-input-group", "search-input", "password-input"]
const INPUT_GROUP_HOST = INPUT_GROUP_SLOTS.map((slot) => `[data-slot="${slot}"]`).join(", ")

function isInputGroupEl(el: HTMLElement | null | undefined): el is HTMLElement {
  return INPUT_GROUP_SLOTS.includes(el?.getAttribute("data-slot") ?? "")
}

function scanInputGroup(children: React.ReactNode) {
  let hasTextarea = false
  let hasBlockStart = false
  let hasBlockEnd = false
  let hasInlineStart = false
  let hasInlineEnd = false
  let controlDisabled = false
  let controlInvalid = false

  const visit = (node: React.ReactNode, direct: boolean) => {
    if (node == null || typeof node === "boolean") return
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) visit(node[i], direct)
      return
    }
    if (!React.isValidElement<Record<string, unknown>>(node)) return
    if (node.type === React.Fragment) {
      visit(node.props.children as React.ReactNode, direct)
      return
    }
    if (direct) {
      if (node.type === InputGroupTextarea || node.type === "textarea") {
        hasTextarea = true
      } else if (node.type === InputGroupAddon || typeof node.props["data-align"] === "string") {
        const align =
          node.type === InputGroupAddon
            ? ((node.props.align as string | undefined) ?? "inline-start")
            : (node.props["data-align"] as string)
        if (align === "block-start") hasBlockStart = true
        else if (align === "block-end") hasBlockEnd = true
        else if (align === "inline-start") hasInlineStart = true
        else if (align === "inline-end") hasInlineEnd = true
      }
    }
    if (
      !controlDisabled &&
      (node.type === InputGroupInput ||
        node.type === InputGroupTextarea ||
        node.props["data-slot"] === "input-group-control") &&
      Boolean(node.props.disabled)
    ) {
      controlDisabled = true
    }
    if (
      !controlInvalid &&
      (node.props["aria-invalid"] === true || node.props["aria-invalid"] === "true")
    ) {
      controlInvalid = true
    }
    if (node.props.children !== undefined) {
      visit(node.props.children as React.ReactNode, false)
    }
  }

  visit(children, true)
  return { hasTextarea, hasBlockStart, hasBlockEnd, hasInlineStart, hasInlineEnd, controlDisabled, controlInvalid }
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
  const {
    hasTextarea,
    hasBlockStart,
    hasBlockEnd,
    hasInlineStart,
    hasInlineEnd,
    controlDisabled,
    controlInvalid,
  } = scanInputGroup(children)
  return (
    <div
      data-slot="input-group"
      data-size={size}
      data-variant={variant}
      data-has-textarea={hasTextarea ? "" : undefined}
      data-has-block-start={hasBlockStart ? "" : undefined}
      data-has-block-end={hasBlockEnd ? "" : undefined}
      data-has-block={hasBlockStart || hasBlockEnd ? "" : undefined}
      data-has-inline-start={hasInlineStart ? "" : undefined}
      data-has-inline-end={hasInlineEnd ? "" : undefined}
      data-control-disabled={controlDisabled ? "" : undefined}
      data-control-invalid={controlInvalid ? "" : undefined}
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
          target.closest(INPUT_GROUP_HOST) === e.currentTarget
        ) {
          try {
            e.currentTarget.toggleAttribute("data-control-focus-visible", target.matches(":focus-visible"))
          } catch {
            // jsdom fallback
          }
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
    const parent = localRef.current?.parentElement
    if (!isInputGroupEl(parent)) return
    const releaseAlign = incrementFlag(parent, `data-has-${align}`)
    const releaseBlock =
      align === "block-start" || align === "block-end"
        ? incrementFlag(parent, "data-has-block")
        : () => {}
    return () => {
      releaseAlign()
      releaseBlock()
    }
  }, [align])
  return (
    <div
      ref={composedRef}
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

function InputGroupInput(allProps: React.ComponentProps<"input">) {
  const { className, ref, ...props } = allProps
  const localRef = React.useRef<HTMLInputElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  const disabled = Boolean(props.disabled)
  const invalid = props["aria-invalid"] === true || props["aria-invalid"] === "true"
  React.useLayoutEffect(() => {
    const el = localRef.current
    if (!el || el.closest("[popover]")) return
    const parent = el.parentElement
    const releaseDisabled =
      disabled && isInputGroupEl(parent) ? incrementFlag(parent, "data-control-disabled") : () => {}
    const host = el.closest<HTMLElement>(INPUT_GROUP_HOST)
    const releaseInvalid = invalid ? incrementFlag(host, "data-control-invalid") : () => {}
    return () => {
      releaseDisabled()
      releaseInvalid()
    }
  }, [disabled, invalid])
  return (
    <Input
      ref={composedRef}
      data-slot="input-group-control"
      className={cn("pk-input-group-input flex-1", className)}
      {...props}
    />
  )
}

function InputGroupTextarea(allProps: React.ComponentProps<"textarea">) {
  const { className, ref, ...props } = allProps
  const localRef = React.useRef<HTMLTextAreaElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  const disabled = Boolean(props.disabled)
  const invalid = props["aria-invalid"] === true || props["aria-invalid"] === "true"
  React.useLayoutEffect(() => {
    const el = localRef.current
    if (!el || el.closest("[popover]")) return
    const parent = el.parentElement
    const host = el.closest<HTMLElement>(INPUT_GROUP_HOST)
    const releaseTextarea = isInputGroupEl(parent) ? incrementFlag(parent, "data-has-textarea") : () => {}
    const releaseDisabled = disabled ? incrementFlag(host, "data-control-disabled") : () => {}
    const releaseInvalid = invalid ? incrementFlag(host, "data-control-invalid") : () => {}
    return () => {
      releaseTextarea()
      releaseDisabled()
      releaseInvalid()
    }
  }, [disabled, invalid])
  return (
    <Textarea
      ref={composedRef}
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
