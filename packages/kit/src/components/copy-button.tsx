"use client"

import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { useKitStrings } from "./kit-provider"

/**
 * Writes text to the clipboard and resolves to whether it got there. Never rejects. Uses the async
 * Clipboard API and falls back to a hidden textarea and `execCommand("copy")` where that API is
 * missing (an insecure context, an older webview).
 */
async function writeClipboard(text: string): Promise<boolean> {
  // A page that is still putting a long copy together gives it up, or that would replace this one.
  if (typeof document !== "undefined") document.dispatchEvent(new Event("penguin:clipboard-write"))
  try {
    if (typeof globalThis.navigator?.clipboard?.writeText === "function") {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Refused (no permission, document not focused): try the fallback.
  }
  if (typeof document === "undefined") return false
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "")
  area.style.position = "fixed"
  area.style.opacity = "0"
  document.body.appendChild(area)
  const active = document.activeElement as HTMLElement | null
  area.select()
  let ok = false
  try {
    ok = document.execCommand("copy")
  } catch {
    ok = false
  }
  area.remove()
  active?.focus?.({ preventScroll: true })
  return ok
}

/**
 * A transient "just copied" flag. `copy(text)` writes the text and, only when the write landed,
 * sets `copied` for `timeout` ms. A second copy restarts the timer; unmounting clears it.
 */
function useCopyToClipboard({
  timeout = 1500,
  onCopy,
  onCopyError,
}: {
  timeout?: number
  onCopy?: (text: string) => void
  onCopyError?: (text: string) => void
} = {}) {
  const [copied, setCopied] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )
  const copy = React.useCallback(
    async (text: string) => {
      const ok = await writeClipboard(text)
      if (!ok) {
        onCopyError?.(text)
        return false
      }
      onCopy?.(text)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        timer.current = null
        setCopied(false)
      }, timeout)
      return true
    },
    [timeout, onCopy, onCopyError]
  )
  return { copied, copy }
}

/**
 * A button that copies `value` to the clipboard. The copy icon turns into a check once the text
 * has actually reached the clipboard, and a polite live region announces it; the button's name
 * and visible label never change. Icon-only by default (`size="icon-sm"`, named "Copy"); pass
 * children for a labelled button.
 */
function CopyButton({
  value,
  timeout,
  onCopy,
  onCopyError,
  variant = "ghost",
  size,
  className,
  children,
  onClick,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "value"> & {
  /** The text to copy, or a function that returns it at click time. */
  value: string | (() => string)
  /** How long the check stays, in ms. */
  timeout?: number
  /** Called after the text reached the clipboard. */
  onCopy?: (text: string) => void
  /** Called when the browser refused the write. */
  onCopyError?: (text: string) => void
}) {
  const t = useKitStrings()
  const { copied, copy } = useCopyToClipboard({ timeout, onCopy, onCopyError })
  const labelled = React.Children.count(children) > 0
  return (
    <>
      <Button
        data-slot="copy-button"
        data-copied={copied || undefined}
        variant={variant}
        size={size ?? (labelled ? "sm" : "icon-sm")}
        aria-label={ariaLabel ?? (labelled ? undefined : t.copy)}
        className={cn("pk-copy-button", className)}
        onClick={(event) => {
          onClick?.(event)
          if (event.defaultPrevented) return
          void copy(typeof value === "function" ? value() : value)
        }}
        {...props}
      >
        {/* Both icons share one cell and cross-fade: the check scales in as the copy icon leaves. */}
        <span data-icon={labelled ? "inline-start" : undefined} aria-hidden className="pk-copy-button-icons grid shrink-0 place-items-center">
          <CopyIcon className="pk-copy-button-icon pk-copy-button-copy-icon col-start-1 row-start-1" />
          <CheckIcon className="pk-copy-button-icon pk-copy-button-check-icon col-start-1 row-start-1" />
        </span>
        {children}
      </Button>
      {/* A sibling, not a child, so it joins neither the label nor the accessible name. */}
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {copied ? t.copied : ""}
      </span>
    </>
  )
}

export { CopyButton, useCopyToClipboard, writeClipboard }
