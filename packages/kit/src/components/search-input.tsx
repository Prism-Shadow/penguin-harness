"use client"

import * as React from "react"
import { SearchIcon, XIcon } from "lucide-react"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./input-group"
import { useKitStrings } from "./kit-provider"

/**
 * A search box: an InputGroup with a magnifier, a `type="search"` input and a clear button. It
 * filters what is already on screen, so it is named by `aria-label` (default "Search") rather
 * than a visible label, and never offers saved logins.
 *
 * Escape in a box that holds text clears it and stops there, so one press empties the search
 * instead of also closing the dialog or popover around it; in an empty box Escape passes through.
 * The clear button's room is always reserved, so the text never shifts when it appears.
 */
function SearchInput({
  className,
  value,
  defaultValue,
  onValueChange,
  onClear,
  onChange,
  onKeyDown,
  disabled,
  size,
  variant,
  touch,
  icon = <SearchIcon aria-hidden />,
  ref,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "defaultValue" | "type" | "size"> & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Called after the clear button or Escape emptied the box. */
  onClear?: () => void
  /** The InputGroup's size: `sm` is the 28px toolbar control, `lg` the search row of a panel. */
  size?: "sm" | "default" | "lg"
  /** `plain`: no edge, ground or ring, for the search row at the top of a panel. */
  variant?: "default" | "plain"
  /** At least 40px under a finger. */
  touch?: boolean
  /** `null` where the row around it draws the magnifier: the text starts at `--search-input-start`. */
  icon?: React.ReactNode
}) {
  const t = useKitStrings()
  const [inner, setInner] = React.useState(defaultValue ?? "")
  const current = useShown(value, inner, defaultValue ?? "")
  const input = React.useRef<HTMLInputElement | null>(null)
  const setRef = React.useCallback(
    (el: HTMLInputElement | null) => {
      input.current = el
      if (typeof ref === "function") ref(el)
      else if (ref) ref.current = el
    },
    [ref]
  )
  const set = (next: string) => {
    if (value === undefined) setInner(next)
    onValueChange?.(next)
  }
  const clear = () => {
    set("")
    onClear?.()
    input.current?.focus()
  }
  return (
    <InputGroup
      data-slot="search-input"
      data-disabled={disabled || undefined}
      size={size}
      variant={variant}
      touch={touch}
      className={cn("pk-search-input", className)}
    >
      {icon !== null && <InputGroupAddon>{icon}</InputGroupAddon>}
      <InputGroupInput
        ref={setRef}
        type="search"
        autoComplete="off"
        spellCheck={false}
        aria-label={ariaLabel ?? (props["aria-labelledby"] || props.id ? undefined : t.search)}
        value={current}
        disabled={disabled}
        onChange={(event) => {
          onChange?.(event)
          set(event.currentTarget.value)
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.key !== "Escape" || event.nativeEvent.isComposing) return
          if (current === "") return
          event.preventDefault()
          event.stopPropagation()
          clear()
        }}
        className={cn(
          "peer pk-search-input-input placeholder-shown:text-ellipsis [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:appearance-none",
          icon === null && "ps-(--search-input-start)"
        )}
        {...props}
      />
      {/* A plain field is as wide as its panel: while it is empty, the unseen button's room is the
          placeholder's. One as wide as what it holds would jump with the first letter. */}
      <InputGroupAddon
        align="inline-end"
        className={cn(
          "pk-search-input-clear-slot",
          variant === "plain" && "peer-placeholder-shown:absolute peer-placeholder-shown:end-0"
        )}
      >
        <InputGroupButton
          size="icon-xs"
          aria-label={t.clearSearch}
          data-slot="search-input-clear"
          disabled={disabled}
          onClick={clear}
          // It fades in with the first character and out when the field empties (the button's own
          // opacity transition); while hidden it is inert, out of the tab order and the a11y tree.
          inert={current === "" || undefined}
          className={cn("pk-search-input-clear", current === "" && "pointer-events-none opacity-0")}
        >
          <XIcon />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

export { SearchInput }
