"use client"

import * as React from "react"
import { EyeIcon, EyeOffIcon } from "lucide-react"
import { cn } from "../lib/utils"

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./input-group"
import { useKitStrings } from "./kit-provider"

/**
 * A password field: an InputGroup with a `type="password"` input and a show/hide button at its end.
 * The button's name says what a press does ("Show password" / "Hide password") and flips with the
 * state, so it carries no `aria-pressed`. Pressing it keeps focus where it was and the caret where
 * it was, so a reader can reveal, check and keep typing. Text never shifts: the button's room is
 * always there.
 *
 * Other props reach the `<input>` (`autoComplete`, `aria-invalid`, `name`…), and so does a `ref`.
 * Leading addons (a key icon) compose as in any InputGroup: pass them as `children`.
 */
function PasswordInput({
  className,
  visible,
  defaultVisible = false,
  onVisibleChange,
  disabled,
  children,
  autoComplete = "current-password",
  ...props
}: Omit<React.ComponentProps<"input">, "type"> & {
  /** Whether the text is shown, controlled. */
  visible?: boolean
  /** Whether the text is shown at first, uncontrolled. */
  defaultVisible?: boolean
  onVisibleChange?: (visible: boolean) => void
}) {
  const t = useKitStrings()
  const [inner, setInner] = React.useState(defaultVisible)
  const shown = visible ?? inner
  const toggle = () => {
    const next = !shown
    if (visible === undefined) setInner(next)
    onVisibleChange?.(next)
  }
  const label = shown ? t.hidePassword : t.showPassword
  return (
    <InputGroup
      data-slot="password-input"
      data-visible={shown || undefined}
      data-disabled={disabled || undefined}
      className={cn("pk-password-input", className)}
    >
      {children}
      <InputGroupInput
        type={shown ? "text" : "password"}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        disabled={disabled}
        className="pk-password-input-input"
        {...props}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          data-slot="password-input-toggle"
          aria-label={label}
          title={label}
          aria-controls={props.id}
          disabled={disabled}
          // Keep focus (and the caret) in the field when the button is clicked.
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
          className="pk-password-input-toggle"
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

export { PasswordInput }
