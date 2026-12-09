"use client"

import * as React from "react"
import { GripVerticalIcon } from "lucide-react"
import { useControllableState } from "../lib/controlled"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

type Drag = { id: string; from: number; mode: "pointer" | "keyboard" }

type SortableContextValue = {
  order: string[]
  drag: Drag | null
  start: (id: string, mode: Drag["mode"]) => void
  moveTo: (index: number) => void
  drop: () => void
  cancel: () => void
  listRef: React.RefObject<HTMLUListElement | null>
  labelOf: (id: string) => string
  register: (id: string, label: () => string) => () => void
}

const SortableContext = React.createContext<SortableContextValue | null>(null)
const SortableItemContext = React.createContext<string | null>(null)

function useSortable() {
  const ctx = React.useContext(SortableContext)
  if (!ctx) throw new Error("SortableList parts must be used inside <SortableList>")
  return ctx
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""))

function moveItem(list: string[], from: number, to: number) {
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/**
 * A list people put in order by dragging a handle, or from the keyboard: focus a handle, press
 * Space to pick the item up, the arrow keys to move it, Space to drop it and Escape to put it back.
 * Each move is announced. `value` is the ids in order; the items are rendered in the order you
 * give them, so map over `value` to render them.
 */
function SortableList({
  value: valueProp,
  defaultValue = [],
  onValueChange,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"ul">, "defaultValue"> & {
  /** The item ids, in order. */
  value?: string[]
  defaultValue?: string[]
  /** Called with the new order when an item is dropped in a new place. */
  onValueChange?: (value: string[]) => void
}) {
  const t = useKitStrings()
  const [value, setValue] = useControllableState(valueProp, defaultValue)
  const [drag, setDrag] = React.useState<Drag | null>(null)
  const [draft, setDraft] = React.useState<string[] | null>(null)
  const [announcement, setAnnouncement] = React.useState("")
  const listRef = React.useRef<HTMLUListElement>(null)
  const labels = React.useRef(new Map<string, () => string>())
  const order = draft ?? value

  const labelOf = React.useCallback((id: string) => labels.current.get(id)?.() || id, [])
  const register = React.useCallback((id: string, label: () => string) => {
    labels.current.set(id, label)
    return () => {
      labels.current.delete(id)
    }
  }, [])

  const ctx: SortableContextValue = {
    order,
    drag,
    listRef,
    labelOf,
    register,
    start(id, mode) {
      const from = value.indexOf(id)
      if (from < 0) return
      setDrag({ id, from, mode })
      setDraft(value)
      if (mode === "keyboard") setAnnouncement(fill(t.sortableGrabbed, { item: labelOf(id) }))
    },
    moveTo(index) {
      if (!drag || !draft) return
      const from = draft.indexOf(drag.id)
      const to = Math.max(0, Math.min(draft.length - 1, index))
      if (from === to) return
      setDraft(moveItem(draft, from, to))
      if (drag.mode === "keyboard")
        setAnnouncement(fill(t.sortableMoved, { item: labelOf(drag.id), position: to + 1, count: draft.length }))
    },
    drop() {
      if (!drag || !draft) return
      const to = draft.indexOf(drag.id)
      if (drag.mode === "keyboard")
        setAnnouncement(fill(t.sortableDropped, { item: labelOf(drag.id), position: to + 1, count: draft.length }))
      if (to !== drag.from) {
        setValue(draft)
        onValueChange?.(draft)
      }
      setDrag(null)
      setDraft(null)
    },
    cancel() {
      if (!drag) return
      if (drag.mode === "keyboard")
        setAnnouncement(fill(t.sortableCanceled, { item: labelOf(drag.id), position: drag.from + 1 }))
      setDrag(null)
      setDraft(null)
    },
  }

  // Render the items in the working order while an item is moving.
  const items = React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<{ value?: string }>[]
  const sorted = draft
    ? draft.map((id) => items.find((item) => item.props.value === id)).filter((item) => item != null)
    : items

  return (
    <SortableContext.Provider value={ctx}>
      <ul
        ref={listRef}
        data-slot="sortable-list"
        data-dragging={drag ? "" : undefined}
        className={cn("pk-sortable-list flex flex-col", className)}
        {...props}
      >
        {sorted}
      </ul>
      <span aria-live="assertive" aria-atomic="true" className="sr-only">
        {announcement}
      </span>
    </SortableContext.Provider>
  )
}

/** One item. `value` is its id in the list's `value`. */
function SortableItem({
  value,
  className,
  ref,
  ...props
}: React.ComponentProps<"li"> & { value: string }) {
  const { drag, register } = useSortable()
  const itemRef = React.useRef<HTMLLIElement | null>(null)
  React.useEffect(
    () =>
      register(value, () => {
        const el = itemRef.current
        const label = el?.querySelector<HTMLElement>("[data-slot=sortable-item-label]") ?? el
        return label?.textContent?.trim() ?? ""
      }),
    [register, value]
  )
  const setRef = React.useCallback(
    (node: HTMLLIElement | null) => {
      itemRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )
  return (
    <SortableItemContext.Provider value={value}>
      <li
        ref={setRef}
        data-slot="sortable-item"
        data-sortable-id={value}
        data-dragging={drag?.id === value ? "" : undefined}
        className={cn("pk-sortable-item relative flex items-center", className)}
        {...props}
      />
    </SortableItemContext.Provider>
  )
}

/** The words that name the item when a move is announced. Without it, the item's text is used. */
function SortableItemLabel({ className, ref, ...props }: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(ref, titleRef)
  return <span ref={composedRef} data-slot="sortable-item-label" className={cn("pk-sortable-item-label min-w-0 flex-1 truncate", className)} {...props} />
}

/**
 * The grip that moves the item: drag it, or focus it and press Space. Children replace the grip
 * icon. It is named "Drag to reorder" with the item's name unless you name it.
 */
function SortableItemHandle({
  className,
  children,
  onKeyDown,
  onPointerDown,
  ...props
}: React.ComponentProps<"button">) {
  const t = useKitStrings()
  const ctx = useSortable()
  const id = React.useContext(SortableItemContext)
  const ref = React.useRef<HTMLButtonElement>(null)
  const grabbed = ctx.drag?.id === id
  const index = id ? ctx.order.indexOf(id) : -1

  // The list re-renders in a new order while moving: keep focus on the handle that moves.
  React.useLayoutEffect(() => {
    if (grabbed && ctx.drag?.mode === "keyboard" && document.activeElement !== ref.current) ref.current?.focus()
  })

  const onPointerMove = (event: PointerEvent) => {
    const list = ctx.listRef.current
    if (!list) return
    const rows = Array.from(list.querySelectorAll<HTMLElement>(":scope > [data-slot=sortable-item]"))
    let target = rows.length - 1
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i].getBoundingClientRect()
      if (event.clientY < rect.top + rect.height / 2) {
        target = i
        break
      }
    }
    latestMove.current(target)
  }
  const latestMove = React.useRef(ctx.moveTo)
  latestMove.current = ctx.moveTo
  const latestDrop = React.useRef(ctx.drop)
  latestDrop.current = ctx.drop

  return (
    <button
      ref={ref}
      type="button"
      data-slot="sortable-item-handle"
      aria-label={props["aria-label"] ?? (id ? t.dragToReorderItem.replace("{item}", ctx.labelOf(id)) : t.dragToReorder)}
      aria-pressed={grabbed}
      aria-describedby={props["aria-describedby"]}
      className={cn("pk-sortable-item-handle flex shrink-0 items-center justify-center", className)}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        if (event.defaultPrevented || event.button !== 0 || !id || ctx.drag) return
        event.preventDefault()
        ref.current?.focus({ preventScroll: true })
        ctx.start(id, "pointer")
        const up = () => {
          window.removeEventListener("pointermove", onPointerMove)
          window.removeEventListener("pointerup", up)
          window.removeEventListener("pointercancel", up)
          // Drop after the last move has rendered.
          requestAnimationFrame(() => latestDrop.current())
        }
        window.addEventListener("pointermove", onPointerMove)
        window.addEventListener("pointerup", up)
        window.addEventListener("pointercancel", up)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented || !id) return
        const vertical = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>
        if (!grabbed) {
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault()
            ctx.start(id, "keyboard")
          }
          return
        }
        if (event.key in vertical) {
          event.preventDefault()
          ctx.moveTo(index + vertical[event.key])
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault()
          ctx.moveTo(event.key === "Home" ? 0 : ctx.order.length - 1)
        } else if (event.key === " " || event.key === "Enter") {
          event.preventDefault()
          ctx.drop()
        } else if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") event.preventDefault()
          ctx.cancel()
        }
      }}
      onBlur={() => {
        if (grabbed && ctx.drag?.mode === "keyboard" && document.activeElement !== ref.current) {
          // Focus moved on (a click elsewhere): put the item back.
          requestAnimationFrame(() => {
            if (document.activeElement !== ref.current) ctx.cancel()
          })
        }
      }}
      {...props}
    >
      {children ?? <GripVerticalIcon aria-hidden="true" />}
    </button>
  )
}

export { SortableList, SortableItem, SortableItemLabel, SortableItemHandle }
