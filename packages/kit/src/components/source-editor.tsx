"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react"
import { SourceCode } from "./source-code"
import type { SourceLayout } from "./source-code"
import { cn } from "../lib/utils"

/** The first visible line and its offset survive rewrapping and virtual chunk layout. */
interface SourcePlace {
  line: number
  inset: number
  top: number
  left: number
}

interface SourcePositioning {
  readCodePlace: (box: HTMLElement) => SourcePlace
  restoreCodePlace: (box: HTMLElement, position: SourcePlace) => void
  lineStartOffset: (value: string, line: number) => number
  caretAfterReplace: (before: string, after: string, offset: number) => number
}

/** Ctrl+S or ⌘S without Alt: the save key when the caller names no binding. */
function isDefaultSaveKey(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s"
}

/**
 * The index of the first rendered line wholly inside the scroll box. Wholly, not partly: a caret
 * on a line cut by the top edge is one the browser scrolls into view at the first keystroke, or
 * when focus comes back from a dialog — the very jump the opening position is there to avoid.
 */
function firstVisibleLine({ line, inset }: SourcePlace): number {
  return line < 0 ? 0 : inset < -1 ? line + 1 : line
}

export interface SourceEditorProps {
  layout: SourceLayout
  positioning: SourcePositioning
  /** Current document text. */
  value: string
  /** The textarea's accessible name (e.g. "Editing notes.md"). */
  label: string
  /** Soft-wrap long lines instead of scrolling sideways. */
  wrap?: boolean
  /** Where the source view was before opening the editor; the editor opens there. */
  initialScroll?: SourcePlace
  /** The scroll box ref, for a caller that reads or hands back the scroll position. */
  hostRef?: RefObject<HTMLDivElement | null>
  /** Optional class names appended to the editor scroll host. */
  className?: string
  onChange: (next: string) => void
  onSave?: () => void
  /** Whether a keydown is the save shortcut; defaults to ⌘S / Ctrl+S. */
  isSaveKey?: (event: KeyboardEvent) => boolean
}

export function SourceEditor({
  layout,
  positioning,
  value,
  label,
  wrap = false,
  initialScroll,
  hostRef,
  className,
  onChange,
  onSave,
  isSaveKey = isDefaultSaveKey,
}: SourceEditorProps) {
  const { readCodePlace, restoreCodePlace, lineStartOffset, caretAfterReplace } = positioning
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const host = useRef<HTMLDivElement | null>(null)
  const setHost = useCallback(
    (el: HTMLDivElement | null) => {
      host.current = el
      if (hostRef) hostRef.current = el
    },
    [hostRef]
  )
  /** The text the textarea itself last produced: a `value` that differs came from outside. */
  const own = useRef(value)
  /** The caret and the scroll as the reader last left them, for an outside replacement to keep. */
  const place = useRef({ start: 0, end: 0, top: 0, left: 0 })
  // An IME writes its candidate text into the textarea before it reaches `value`, and the
  // textarea's text is transparent — so the layers swap for the length of the composition.
  const [composing, setComposing] = useState(false)

  // Opening: the source view's place, the caret at the start of the first line wholly in view,
  // and focus taken without scrolling to wherever the caret would otherwise have been.
  useLayoutEffect(() => {
    const box = host.current
    const textarea = ref.current
    if (box === null || textarea === null) return
    if (initialScroll !== undefined) restoreCodePlace(box, initialScroll)
    const caret = lineStartOffset(textarea.value, firstVisibleLine(readCodePlace(box)))
    textarea.setSelectionRange(caret, caret)
    textarea.focus({ preventScroll: true })
    place.current = { start: caret, end: caret, top: box.scrollTop, left: box.scrollLeft }
    // The opening position is read once: a later scroll is the reader's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Text replaced from outside: same line and column, same scroll.
  useLayoutEffect(() => {
    const box = host.current
    const textarea = ref.current
    if (box === null || textarea === null || value === own.current) return
    const before = own.current
    own.current = value
    const { start, end, top, left } = place.current
    textarea.setSelectionRange(
      caretAfterReplace(before, value, start),
      caretAfterReplace(before, value, end)
    )
    box.scrollTop = top
    box.scrollLeft = left
  }, [value, caretAfterReplace])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (isSaveKey(e.nativeEvent)) {
      // A held chord repeats: every repeat is kept from the browser (Save Page), one save runs.
      e.preventDefault()
      if (!e.repeat) onSave?.()
    }
  }

  const remember = (textarea: HTMLTextAreaElement): void => {
    place.current.start = textarea.selectionStart
    place.current.end = textarea.selectionEnd
  }

  return (
    <div
      ref={setHost}
      data-slot="source-editor"
      // The composing flag rides on the scroll box so the CSS can swap the layers without the
      // surface needing to know an IME exists.
      data-composing={composing}
      onScroll={(e) => {
        place.current.top = e.currentTarget.scrollTop
        place.current.left = e.currentTarget.scrollLeft
      }}
      className={cn(
        "pk-source-editor-host h-full min-h-0 overflow-auto text-xs leading-relaxed scrollbar-gutter-stable",
        className
      )}
    >
      <SourceCode layout={layout} wrap={wrap} className="pk-source-editor">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => {
            own.current = e.target.value
            remember(e.target)
            onChange(e.target.value)
          }}
          onSelect={(e) => remember(e.currentTarget)}
          onKeyDown={onKeyDown}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          aria-label={label}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap={wrap ? "soft" : "off"}
        />
      </SourceCode>
    </div>
  )
}
