import * as React from "react"
import { cn } from "../lib/utils"

/** Where a line stands, for a list that draws only the lines in sight: CSS lengths from its top.
 * Give both: a line with `top` alone is drawn without height. */
interface Placed {
  top?: string
  height?: string
}
const placed = ({ top, height }: Placed, style?: React.CSSProperties) =>
  top === undefined ? { height, ...style } : { top, height, ...style }

/**
 * The list of one search field, for more lines than Command can keep on the page: you draw the lines
 * in sight and hold the highlight, and the keys stay with the field, which names the list in
 * `aria-controls` and the highlighted line in `aria-activedescendant`. With `empty`, nothing to
 * choose, it is a plain box for the words that say so.
 */
function Listbox({ empty, className, ...props }: React.ComponentProps<"div"> & { empty?: boolean }) {
  const { "aria-label": label, ...rest } = props
  return (
    <div
      data-slot="listbox"
      {...(empty ? {} : { role: "listbox", "aria-label": label })}
      className={cn("relative outline-none", className)}
      {...rest}
    />
  )
}

/**
 * What a search field says of its Listbox, for any of the kit's fields:
 * `<Input {...listboxField("files", "files-3")} />`. `list` is the Listbox's id, `active` the id of
 * the highlighted line.
 */
const listboxField = (list: string, active?: string) =>
  ({
    role: "combobox",
    "aria-expanded": true,
    "aria-autocomplete": "list",
    "aria-controls": list,
    "aria-activedescendant": active,
  }) as const

/**
 * One line to choose. `place` and `of` say which it is among them all, since the others may not be
 * on the page. The highlight is `highlighted`, or `selected` in a list where the two are one.
 */
function ListboxOption({
  place,
  of,
  selected = false,
  highlighted,
  top,
  height,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> &
  Placed & { place: number; of: number; selected?: boolean; highlighted?: boolean }) {
  return (
    <div
      role="option"
      data-slot="listbox-option"
      aria-selected={selected}
      aria-posinset={place}
      aria-setsize={of}
      data-highlighted={highlighted || undefined}
      className={cn(
        "flex cursor-default items-center gap-3 rounded-lg px-2.5 text-sm select-none aria-disabled:opacity-50 data-highlighted:bg-highlight",
        highlighted === undefined && "aria-selected:bg-highlight not-aria-selected:hover:bg-muted/50",
        top !== undefined && "absolute inset-x-0 contain-strict",
        className
      )}
      style={placed({ top, height }, style)}
      {...props}
    />
  )
}

/** A heading over some lines, or a sentence under them. Not one of the choices. */
function ListboxLabel({ top, height, className, style, ...props }: React.ComponentProps<"div"> & Placed) {
  return (
    <div
      role="presentation"
      data-slot="listbox-label"
      className={cn(
        "flex items-end gap-3 px-2.5 pb-1.5 text-xs font-medium text-muted-foreground",
        top !== undefined && "absolute inset-x-0",
        className
      )}
      style={placed({ top, height }, style)}
      {...props}
    />
  )
}

export { Listbox, listboxField, ListboxOption, ListboxLabel }
