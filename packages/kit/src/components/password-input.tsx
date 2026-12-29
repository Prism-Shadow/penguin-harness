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
 * A secret that is no login (an API key, a token) takes `autoComplete="off"`. Browsers ignore that
 * word in a password field and fill in the saved login, so it goes out as `new-password`, the one
 * value they leave empty, with the attributes password managers read.
 *
 * Other props reach the `<input>` (`autoComplete`, `aria-invalid`, `name`…), and so does a `ref`.
 * Leading addons (a key icon) compose as in any InputGroup: pass them as `children`.
 */
const swapIcon = "col-start-1 row-start-1 transition-[scale,opacity] duration-(--duration-state) ease-(--ease-out)"
const swapIconOut = "scale-50 opacity-0"

/** What keeps a browser and the password managers out of a secret that is no login. */
const noLogin = {
  autoComplete: "new-password",
  "data-1p-ignore": "",
  "data-lpignore": "true",
  "data-bwignore": "",
  "data-form-type": "other",
}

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
  // A browser puts the caret at the start when a field changes its type.
  const caret = React.useRef<{ input: HTMLInputElement; start: number | null; end: number | null }>(null)
  React.useLayoutEffect(() => {
    const at = caret.current
    caret.current = null
    if (!at) return
    // Chromium drops a selection set before the changed field has been laid out.
    at.input.getBoundingClientRect()
    at.input.setSelectionRange(at.start, at.end)
  }, [shown])
  const toggle = (event: React.MouseEvent<HTMLElement>) => {
    const next = !shown
    const input = event.currentTarget.closest("[data-slot=password-input]")?.querySelector("input")
    if (input && input === input.ownerDocument.activeElement) caret.current = { input, start: input.selectionStart, end: input.selectionEnd }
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
        {...(autoComplete === "off" ? noLogin : { autoComplete })}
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
          {/* Both eyes share one cell and cross-fade as the password shows or hides. */}
          <span aria-hidden className="grid place-items-center">
            <EyeIcon className={cn(swapIcon, shown && swapIconOut)} />
            <EyeOffIcon className={cn(swapIcon, !shown && swapIconOut)} />
          </span>
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

export { PasswordInput }
