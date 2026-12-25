"use client"

import * as React from "react"
import { PencilIcon } from "lucide-react"
import { useShown } from "../lib/controlled"
import { useSwapAnimation } from "../lib/presence"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"

/**
 * Text that edits in place: a title, a session name, a label in a list. It reads as text in the
 * font around it; a press (or Enter on it) turns it into a text box of the same size. Enter or
 * leaving the box saves, Escape restores what was there. An empty box saves nothing unless
 * `allowEmpty`. `onValueChange` fires once, on save, and only when the text changed.
 */
function EditableText({
  className,
  value,
  defaultValue,
  onValueChange,
  editing,
  defaultEditing = false,
  onEditingChange,
  placeholder,
  disabled,
  allowEmpty,
  maxLength,
  "aria-label": ariaLabel,
  ref,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange"> & {
  value?: string
  defaultValue?: string
  /** Called on save, with the new text, when it differs from the old. */
  onValueChange?: (value: string) => void
  editing?: boolean
  defaultEditing?: boolean
  onEditingChange?: (editing: boolean) => void
  /** Shown while the text is empty. */
  placeholder?: string
  disabled?: boolean
  /** Lets an empty box save the empty string. */
  allowEmpty?: boolean
  maxLength?: number
  /** Names the text box; default the placeholder. */
  "aria-label"?: string
}) {
  const t = useKitStrings()
  const [inner, setInner] = React.useState(defaultValue ?? "")
  const current = useShown(value, inner, defaultValue ?? "")
  const [innerEditing, setInnerEditing] = React.useState(defaultEditing)
  const isEditing = editing !== undefined ? editing : innerEditing
  const [draft, setDraft] = React.useState(current)
  const input = React.useRef<HTMLInputElement>(null)
  const preview = React.useRef<HTMLButtonElement>(null)
  const returnFocus = React.useRef(false)
  // The text and its box swap with a fade.
  const root = React.useRef<HTMLDivElement>(null)
  useSwapAnimation(root, isEditing)
  const composedRoot = useComposedRefs(root, ref)

  const setEditing = (next: boolean) => {
    if (editing === undefined) setInnerEditing(next)
    onEditingChange?.(next)
  }

  React.useEffect(() => {
    if (isEditing) {
      setDraft(current)
      requestAnimationFrame(() => {
        input.current?.focus()
        input.current?.select()
      })
    } else if (returnFocus.current) {
      returnFocus.current = false
      preview.current?.focus()
    }
    // Only when editing starts or stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing])

  const finish = (save: boolean, keepFocus: boolean) => {
    if (save) {
      const next = draft.trim() === "" && !allowEmpty ? current : draft
      if (next !== current) {
        if (value === undefined) setInner(next)
        onValueChange?.(next)
      }
    }
    returnFocus.current = keepFocus
    setEditing(false)
  }

  return (
    <div
      ref={composedRoot}
      data-slot="editable-text"
      data-editing={isEditing || undefined}
      data-disabled={disabled || undefined}
      className={cn("pk-editable-text inline-grid max-w-full min-w-0 items-center", className)}
      {...props}
    >
      {isEditing ? (
        <>
          {/* The box takes this hidden copy's width: measured text, so a Chinese title fits as
              well as a Latin one (a `size` counts Latin-width characters). One space more holds the caret. */}
          <span
            aria-hidden
            data-slot="editable-text-mirror"
            className="pk-editable-text-input pk-editable-text-mirror invisible min-w-0 overflow-hidden whitespace-pre [grid-area:1/1]"
          >
            {(draft || placeholder || "") + " "}
          </span>
          <input
            ref={input}
            data-slot="editable-text-input"
            value={draft}
            maxLength={maxLength}
            placeholder={placeholder}
            aria-label={ariaLabel ?? placeholder}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === "Enter") {
                event.preventDefault()
                finish(true, true)
              } else if (event.key === "Escape") {
                event.preventDefault()
                event.stopPropagation()
                finish(false, true)
              }
            }}
            onBlur={() => finish(true, false)}
            className="pk-editable-text-input w-[calc(100%+--spacing(3))] min-w-0 outline-none [grid-area:1/1]"
            // As wide as the copy above (the cell is that copy less its negative margins), never
            // wider than the row.
            size={1}
          />
        </>
      ) : (
        <button
          ref={preview}
          type="button"
          disabled={disabled}
          data-slot="editable-text-preview"
          data-empty={current === "" || undefined}
          onClick={() => setEditing(true)}
          className="pk-editable-text-preview group/editable-text inline-flex max-w-full min-w-0 items-center text-left outline-none disabled:cursor-default"
        >
          <span className="pk-editable-text-value min-w-0 wrap-break-word">
            {current || placeholder}
          </span>
          <PencilIcon aria-hidden className="pk-editable-text-icon shrink-0" />
          <span className="sr-only">{t.edit}</span>
        </button>
      )}
    </div>
  )
}

export { EditableText }
