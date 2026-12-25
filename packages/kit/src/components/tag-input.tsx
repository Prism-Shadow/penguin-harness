"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { useShown } from "../lib/controlled"
import { textOf, truncateText } from "../lib/text"
import { MotionItem, MotionList } from "./motion-list"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { useKitStrings } from "./kit-provider"

/**
 * One tag: a short label on the muted fill, with a remove button when `onRemove` is given. Used by
 * TagInput, and on its own for a row of staged values (the agents a message goes to, the files it
 * quotes) whose × takes the value back. A long label ends in an ellipsis and carries a title.
 */
function TagInputItem({
  className,
  children,
  onRemove,
  removeLabel,
  disabled,
  ...props
}: React.ComponentProps<"span"> & {
  /** Shows the remove button; called when it is pressed. */
  onRemove?: () => void
  /** The remove button's name; default "Remove <label>". */
  removeLabel?: string
  disabled?: boolean
}) {
  const t = useKitStrings()
  const label = textOf(children)
  return (
    // The props go first: in TagInput the tag is its own motion item, whose generic slot must
    // not replace this one.
    <span
      {...props}
      data-slot="tag-input-item"
      data-disabled={disabled || undefined}
      className={cn(
        "pk-tag-input-item inline-flex max-w-full min-w-0 items-center data-disabled:opacity-50 [&>svg]:shrink-0",
        className
      )}
    >
      {truncateText(children, undefined, { titled: props.title == null })}
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          tabIndex={-1}
          disabled={disabled}
          data-slot="tag-input-item-remove"
          aria-label={removeLabel ?? (label ? t.removeItem.replace("{label}", () => label) : t.remove)}
          className="pk-tag-input-item-remove"
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
        >
          <XIcon aria-hidden />
        </Button>
      ) : null}
    </span>
  )
}

/**
 * A text box that turns what is typed into tags: Enter, a comma or Tab (with text) adds the text as
 * a tag, Backspace in an empty box removes the last tag, and pasting a list splits it on commas and
 * new lines. ArrowLeft at the start of the box moves onto the tags' remove buttons (one tab stop:
 * arrows move between them and back to the box; Backspace, Delete or Enter removes the focused tag
 * and focus moves to its neighbour). Each add and removal is announced. Duplicates and text
 * `validate` rejects are not added (the text stays, so it can be fixed). The value is the list of
 * tags.
 *
 * `id`, `aria-*`, `placeholder` and `name` reach the text box, so a `FieldLabel htmlFor` labels it.
 * With `name`, each tag posts as its own form value.
 */
function TagInput({
  className,
  value,
  defaultValue,
  onValueChange,
  validate,
  max,
  disabled,
  placeholder,
  name,
  id,
  onKeyDown,
  onPaste,
  onBlur,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "defaultValue" | "type" | "max"> & {
  value?: string[]
  defaultValue?: string[]
  onValueChange?: (value: string[]) => void
  /** Return false to refuse a tag. */
  validate?: (tag: string, tags: string[]) => boolean
  /** The most tags the box holds; once full the text box takes no more text (Backspace still removes). */
  max?: number
}) {
  const t = useKitStrings()
  const [inner, setInner] = React.useState<string[]>(defaultValue ?? [])
  const tags = useShown(value ?? undefined, inner, defaultValue ?? [])
  const [text, setText] = React.useState("")
  const [announcement, setAnnouncement] = React.useState("")
  const input = React.useRef<HTMLInputElement>(null)
  const root = React.useRef<HTMLDivElement>(null)
  /** The tag whose remove button should take focus after the next render (-1: the text box). */
  const pendingFocus = React.useRef<number | null>(null)
  const full = max !== undefined && tags.length >= max

  // A tag that was just taken back stays in the DOM while it fades out: skip it.
  const removeButtons = () =>
    Array.from(root.current?.querySelectorAll<HTMLButtonElement>("[data-slot=tag-input-item-remove]") ?? []).filter(
      (button) => tags.includes(button.closest<HTMLElement>("[data-slot=tag-input-item]")?.dataset.value ?? "")
    )
  const focusTag = (index: number) => {
    const buttons = removeButtons()
    if (index < 0 || index >= buttons.length) input.current?.focus()
    else buttons[index].focus()
  }

  React.useLayoutEffect(() => {
    if (pendingFocus.current === null) return
    focusTag(pendingFocus.current)
    pendingFocus.current = null
  })

  const commit = (next: string[]) => {
    if (value == null) setInner(next)
    onValueChange?.(next)
    const added = next.filter((tag) => !tags.includes(tag))
    const removed = tags.filter((tag) => !next.includes(tag))
    const parts = [
      ...added.map((tag) => t.tagAdded.replace("{tag}", tag)),
      ...removed.map((tag) => t.tagRemoved.replace("{tag}", tag)),
    ]
    if (parts.length > 0) setAnnouncement(parts.join(t.listSeparator))
  }
  /** Adds what can be added from `items`; returns the ones that were refused. */
  const add = (items: string[]) => {
    const next = [...tags]
    const refused: string[] = []
    for (const raw of items) {
      const tag = raw.trim()
      if (!tag) continue
      if (next.includes(tag) || (max !== undefined && next.length >= max) || (validate && !validate(tag, next))) {
        refused.push(tag)
        continue
      }
      next.push(tag)
    }
    if (next.length !== tags.length) commit(next)
    return refused
  }
  /** Removes a tag; focus goes to `focusAfter` (a tag index, re-counted after the removal) or the box. */
  const remove = (index: number, focusAfter = -1) => {
    commit(tags.filter((_, i) => i !== index))
    pendingFocus.current = focusAfter
    if (focusAfter < 0) input.current?.focus()
  }

  return (
    <div
      ref={root}
      data-slot="tag-input"
      data-disabled={disabled || undefined}
      className={cn(
        "pk-tag-input relative flex w-full min-w-0 flex-wrap items-center has-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      onMouseDown={(event) => {
        // A press on the box (not on a tag's button) puts the caret in the text box.
        if (event.target === event.currentTarget) {
          event.preventDefault()
          input.current?.focus()
        }
      }}
    >
      {/* A tag added or taken back fades in or out while its neighbours slide into place. */}
      <MotionList>
      {tags.map((tag, index) => (
        <MotionItem
          key={tag}
          render={
        <TagInputItem
          data-value={tag}
          disabled={disabled}
          onRemove={() => remove(index)}
          onKeyDown={(event) => {
            if ((event.target as HTMLElement).dataset.slot !== "tag-input-item-remove") return
            if (event.key === "ArrowLeft") {
              event.preventDefault()
              if (index > 0) focusTag(index - 1)
            } else if (event.key === "ArrowRight") {
              event.preventDefault()
              focusTag(index + 1)
            } else if (event.key === "Home") {
              event.preventDefault()
              focusTag(0)
            } else if (event.key === "End") {
              event.preventDefault()
              input.current?.focus()
            } else if (["Backspace", "Delete", "Enter", " "].includes(event.key)) {
              event.preventDefault()
              // Backspace moves back like it does in text; Delete, Enter and Space keep the place.
              const next = event.key === "Backspace" ? index - 1 : index < tags.length - 1 ? index : index - 1
              remove(index, next < 0 && tags.length > 1 ? 0 : next)
            }
          }}
        >
          {tag}
        </TagInputItem>
          }
        />
      ))}
      </MotionList>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
      {name ? tags.map((tag) => <input key={tag} type="hidden" name={name} value={tag} />) : null}
      <input
        ref={input}
        id={id}
        data-slot="tag-input-input"
        disabled={disabled}
        readOnly={full}
        placeholder={tags.length === 0 ? (placeholder ?? t.addTag) : undefined}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.nativeEvent.isComposing) return
          if (event.key === "Enter" || event.key === "," || (event.key === "Tab" && text.trim() !== "")) {
            if (text.trim() === "") {
              if (event.key === ",") event.preventDefault()
              return
            }
            event.preventDefault()
            const refused = add([text])
            if (refused.length === 0) setText("")
            return
          }
          if (event.key === "Backspace" && text === "" && tags.length > 0) {
            event.preventDefault()
            remove(tags.length - 1)
            return
          }
          if (
            event.key === "ArrowLeft" &&
            tags.length > 0 &&
            event.currentTarget.selectionStart === 0 &&
            event.currentTarget.selectionEnd === 0
          ) {
            event.preventDefault()
            focusTag(tags.length - 1)
          }
        }}
        onPaste={(event) => {
          onPaste?.(event)
          const pasted = event.clipboardData.getData("text")
          if (!/[,\n]/.test(pasted)) return
          event.preventDefault()
          const refused = add(pasted.split(/[,\n]/))
          setText(refused.join(", "))
        }}
        onBlur={(event) => {
          onBlur?.(event)
          if (text.trim() !== "" && add([text]).length === 0) setText("")
        }}
        className="pk-tag-input-input min-w-16 flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        {...props}
      />
    </div>
  )
}

export { TagInput, TagInputItem }
