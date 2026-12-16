"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { useSwapAnimation } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { Kbd, KbdGroup } from "./kbd"
import { useKitStrings } from "./kit-provider"

const MODIFIERS = ["mod", "ctrl", "alt", "shift"] as const

function isApplePlatform() {
  if (typeof navigator === "undefined") return false
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)
}

const APPLE: Record<string, string> = { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" }
const OTHER: Record<string, string> = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift" }
const NAMED: Record<string, string> = {
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  enter: "↵",
  backspace: "⌫",
  delete: "⌦",
  escape: "Esc",
  space: "Space",
  tab: "Tab",
}

/**
 * The keys of a hotkey string (`"mod+shift+k"`) as they are printed on this platform:
 * `["⌘", "⇧", "K"]` on Apple devices, `["Ctrl", "Shift", "K"]` elsewhere. `mod` is ⌘ on Apple
 * devices and Ctrl elsewhere.
 */
function formatHotkey(value: string, { apple = isApplePlatform() }: { apple?: boolean } = {}) {
  if (!value) return []
  return value.split("+").map((part) => {
    const key = part.toLowerCase()
    if (key in APPLE) return (apple ? APPLE : OTHER)[key]
    if (key in NAMED) return NAMED[key]
    return key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1)
  })
}

/** The key of a keydown, layout-independent for letters and digits (Option+K is "k", not "˚"). */
function keyOf(event: React.KeyboardEvent) {
  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(event.code)) return event.code.slice(5)
  if (event.key === " ") return "space"
  return event.key.toLowerCase()
}

function modifiersOf(event: React.KeyboardEvent, apple: boolean) {
  const held: string[] = []
  if (apple ? event.metaKey : event.ctrlKey) held.push("mod")
  if (apple && event.ctrlKey) held.push("ctrl")
  if (event.altKey) held.push("alt")
  if (event.shiftKey) held.push("shift")
  return held
}

/**
 * Records a keyboard shortcut. Focus the box and press the combination: it is written as a
 * hotkey string (`"mod+shift+k"`, where `mod` is ⌘ on Apple devices and Ctrl elsewhere) and shown
 * as keycaps. A combination needs ⌘/Ctrl or Alt (Shift alone only types a capital) unless it is a
 * function key. Backspace or Delete on
 * its own clears it, Escape stops recording (focus stays; Enter or Space records again) and Tab
 * leaves the box. Report a conflict with `aria-invalid` and a
 * `FieldError`.
 */
function HotkeyInput({
  className,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  id,
  "aria-invalid": ariaInvalid,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange"> & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  const t = useKitStrings()
  const [inner, setInner] = React.useState(defaultValue ?? "")
  const current = value !== undefined ? value : inner
  const [recording, setRecording] = React.useState(false)
  const [held, setHeld] = React.useState<string[]>([])
  const [apple, setApple] = React.useState(false)
  React.useEffect(() => setApple(isApplePlatform()), [])
  const box = React.useRef<HTMLButtonElement>(null)

  const commit = (next: string) => {
    if (value === undefined) setInner(next)
    onValueChange?.(next)
  }

  const shown = recording && held.length > 0 ? held : recording ? [] : current ? current.split("+") : []
  // The keys and the prompt ("Press keys") swap with a fade, not a cut.
  const swapRef = React.useRef<HTMLButtonElement>(null)
  useSwapAnimation(swapRef, shown.length > 0 ? "keys" : recording ? "recording" : "idle")
  const composedBox = useComposedRefs(box, swapRef)
  const keys = formatHotkey(shown.join("+"), { apple })
  const readable = formatHotkey(current, { apple }).join(apple ? "" : "+")

  return (
    <div
      data-slot="hotkey-input"
      data-recording={recording || undefined}
      data-disabled={disabled || undefined}
      aria-invalid={ariaInvalid}
      className={cn("pk-hotkey-input relative flex w-full min-w-0 items-center", className)}
      {...props}
    >
      <button
        ref={composedBox}
        id={id}
        type="button"
        disabled={disabled}
        data-slot="hotkey-input-control"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-description={readable || undefined}
        onFocus={() => {
          setRecording(true)
          setHeld([])
        }}
        onBlur={() => {
          setRecording(false)
          setHeld([])
        }}
        onKeyDown={(event) => {
          if (!recording) {
            // Focused but done recording: Backspace or Delete clears, Enter or Space records again.
            if ((event.key === "Backspace" || event.key === "Delete") && current) {
              event.preventDefault()
              commit("")
              setRecording(true)
            }
            return
          }
          const mods = modifiersOf(event, apple)
          const key = keyOf(event)
          const bare = mods.length === 0 || (mods.length === 1 && mods[0] === "shift")
          if (key === "tab" && bare) return
          event.preventDefault()
          event.stopPropagation()
          if (key === "escape" && mods.length === 0) {
            // Stops recording and keeps focus here (Enter or Space records again).
            setRecording(false)
            setHeld([])
            return
          }
          if ((key === "backspace" || key === "delete") && mods.length === 0) {
            commit("")
            setHeld([])
            return
          }
          if (["meta", "control", "alt", "shift", "os"].includes(key)) {
            setHeld(mods)
            return
          }
          const fn = /^f([1-9]|1[0-9]|2[0-4])$/.test(key)
          if (bare && !fn) {
            setHeld([])
            return
          }
          const ordered = MODIFIERS.filter((m) => mods.includes(m))
          commit([...ordered, key].join("+"))
          setHeld([])
          setRecording(false)
        }}
        onKeyUp={(event) => {
          if (recording) setHeld(modifiersOf(event, apple))
        }}
        onClick={() => {
          if (!recording) {
            setRecording(true)
            setHeld([])
          }
        }}
        className="pk-hotkey-input-control flex min-w-0 flex-1 items-center gap-1 self-stretch text-left outline-none disabled:cursor-not-allowed"
      >
        {keys.length > 0 ? (
          <KbdGroup>
            {keys.map((k, i) => (
              <Kbd key={i}>{k}</Kbd>
            ))}
          </KbdGroup>
        ) : (
          <span className="pk-hotkey-input-placeholder truncate">
            {recording ? t.pressKeys : (placeholder ?? t.recordHotkey)}
          </span>
        )}
      </button>
      {current && !disabled ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-slot="hotkey-input-clear"
          aria-label={t.clear}
          className="pk-hotkey-input-clear"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => commit("")}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  )
}

export { HotkeyInput, formatHotkey }
