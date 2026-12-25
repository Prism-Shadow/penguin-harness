"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { useSwapAnimation } from "../lib/presence"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/** `size="lg"` is for a table that is a page's list: taller rows, and room at both edges for their fill. */
function Table({ className, getScrollLabel, size = "default", ...props }: React.ComponentProps<"table"> & {
  size?: "default" | "lg"
  /** A name for the focusable scroll box, read only when columns overflow. */
  getScrollLabel?: (container: HTMLDivElement) => string
}) {
  // The container scrolls sideways when the table is wider; it is then a tab stop.
  const containerRef = useScrollFocusable<HTMLDivElement>(undefined, getScrollLabel)
  return (
    <div ref={containerRef} data-slot="table-container" className="pk-table-container">
      <table
        data-slot="table"
        data-size={size}
        className={cn("pk-table", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader(p: React.ComponentProps<"thead">) {
  const { className, ...props } = p
  return (
    <thead
      data-slot="table-header"
      className={cn("pk-table-header", className)}
      {...props}
    />
  )
}

function TableBody(p: React.ComponentProps<"tbody"> & {
  /** Change it with a new sort, page or filter: the new rows fade in where the old ones were. */
  swapKey?: unknown
}) {
  const { className, swapKey, ref, ...props } = p
  const own = React.useRef<HTMLTableSectionElement>(null)
  useSwapAnimation(own, swapKey)
  return (
    <tbody
      ref={useComposedRefs(ref, own)}
      data-slot="table-body"
      className={cn("pk-table-body", className)}
      {...props}
    />
  )
}

function TableFooter(p: React.ComponentProps<"tfoot">) {
  const { className, ...props } = p
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("pk-table-footer", className)}
      {...props}
    />
  )
}

function TableRow(p: React.ComponentProps<"tr"> & {
  /** While rows are dragged: the line where the one in the hand would land, at this row's edge. */
  drop?: "before" | "after" | undefined
  /** The row in the hand: how far it has followed the pointer, in px. It stands above the others. */
  dragBy?: number | undefined
  /** The next row belongs to it: no rule between them. */
  joined?: boolean
}) {
  const { className, joined, drop, dragBy, style, ...props } = p
  const dragging = dragBy !== undefined
  return (
    <tr
      data-slot="table-row"
      data-drop={drop}
      data-dragging={dragging || undefined}
      className={cn("pk-table-row has-aria-expanded:bg-muted/50", dragging && "relative z-raised", joined && "*:shadow-none", className)}
      style={dragging ? { ...style, transform: `translateY(${dragBy}px)` } : style}
      {...props}
    />
  )
}

function TableHead(p: React.ComponentProps<"th">) {
  const { className, ...props } = p
  return (
    <th
      data-slot="table-head"
      className={cn("pk-table-head", className)}
      {...props}
    />
  )
}

/**
 * The heading of a part of the table, as the first cell of a row: in the head row it stands in place
 * of the first column's name, and over a later part it is a row of its own in that part's `TableBody`,
 * with the `colSpan` of the whole table. The columns are then named once, over the first part.
 */
function TableGroupHead(p: React.ComponentProps<"th">) {
  const { className, ...props } = p
  return (
    <th
      data-slot="table-group-head"
      scope={props.colSpan === undefined ? "col" : "rowgroup"}
      className={cn("pk-table-group-head", className)}
      {...props}
    />
  )
}

function TableCell(p: React.ComponentProps<"td"> & {
  /**
   * For what people type, a name or a title: it wraps, and a word longer than the column breaks, so
   * the columns beside it stay in view. A cell without it keeps its content on one line.
   */
  wrap?: boolean | undefined
}) {
  const { className, wrap, ...props } = p
  return (
    <td
      data-slot="table-cell"
      className={cn("pk-table-cell", wrap && "min-w-20 whitespace-normal wrap-anywhere", className)}
      {...props}
    />
  )
}

/**
 * What a row opens, as a button or a link (`render={<a href="…" />}`) with the row's name in it: it
 * covers the whole row, so a press anywhere opens it. What a cell adds of its own (a note on hover, a
 * menu) takes `relative` to lie over it.
 */
function TableRowButton({ className, render, ...props }: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        ...(render ? {} : { type: "button" as const }),
        className: cn("pk-table-row-button text-start outline-none after:absolute after:inset-0 after:content-['']", className),
      },
      props
    ),
    state: { slot: "table-row-button" },
  })
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("pk-table-caption", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableGroupHead,
  TableRow,
  TableCell,
  TableRowButton,
  TableCaption,
}
