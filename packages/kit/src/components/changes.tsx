"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { ChevronDownIcon } from "lucide-react"
import { fill } from "../lib/duration"
import { cn } from "../lib/utils"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible"
import { useKitStrings } from "./kit-provider"

/**
 * The card at the foot of a task that lists the files it touched: a header naming them,
 * counted, then one row per file. Past `foldAt` rows (on `ChangesList`) the list folds behind a
 * "Show 4 more" row.
 */
function Changes({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="changes"
      className={cn("pk-changes flex w-full min-w-0 flex-col overflow-hidden", className)}
      {...props}
    />
  )
}

function ChangesHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="changes-header"
      className={cn("pk-changes-header flex min-w-0 items-center", className)}
      {...props}
    />
  )
}

/** What the rows are, counted ("3 files changed"). */
function ChangesTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="changes-title"
      className={cn("pk-changes-title min-w-0 flex-1 truncate", className)}
      {...props}
    />
  )
}

/** A text action at the header's end ("Review", "Undo all"). */
function ChangesAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="changes-action"
      className={cn("pk-changes-action flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** The rows. With `foldAt`, rows past it hide behind a toggle row. */
function ChangesList({
  foldAt,
  defaultOpen = false,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { foldAt?: number; defaultOpen?: boolean }) {
  const t = useKitStrings()
  const [open, setOpen] = React.useState(defaultOpen)
  const rows = React.Children.toArray(children)
  const folded = foldAt !== undefined && rows.length > foldAt ? rows.slice(foldAt) : []
  const shown = folded.length ? rows.slice(0, foldAt) : rows
  if (folded.length === 0) {
    return (
      <div
        data-slot="changes-list"
        role="list"
        className={cn("pk-changes-list flex min-w-0 flex-col", className)}
        {...props}
      >
        {shown}
      </div>
    )
  }
  // Folded: the list holds every row (the folded ones through presentational wrappers), and the
  // toggle sits after it, outside the list, so the list's items are the files and nothing else.
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      data-slot="changes-list"
      className={cn("pk-changes-list flex min-w-0 flex-col", className)}
      {...(props as React.ComponentProps<typeof Collapsible>)}
    >
      <div role="list" className="flex min-w-0 flex-col">
        {shown}
        <CollapsibleContent
          role="presentation"
          className="pk-changes-fold h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0"
        >
          <div role="presentation" className="flex min-w-0 flex-col">
            {folded}
          </div>
        </CollapsibleContent>
      </div>
      <CollapsibleTrigger data-slot="changes-toggle" className="pk-changes-toggle group/changes-toggle flex w-full items-center text-left outline-none">
        {open ? t.showLess : fill(t.showMore, { count: folded.length })}
        <ChevronDownIcon aria-hidden="true" className="transition-transform group-aria-expanded/changes-toggle:rotate-180" />
      </CollapsibleTrigger>
    </Collapsible>
  )
}

/**
 * One file. A row that opens something renders as a button or a link (`render`); say what a
 * press does in `ChangesItemHint` at its end, since a chevron would read as "expand".
 */
function ChangesItem({ className, render, ...props }: useRender.ComponentProps<"div">) {
  const element = useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        role: render ? undefined : "listitem",
        className: cn("pk-changes-item group/changes-item flex w-full min-w-0 items-center text-left outline-none", className),
      },
      props
    ),
    state: { slot: "changes-item" },
  })
  // A row rendered as a button or link keeps its role; a listitem around it keeps the list valid.
  return render ? (
    <div role="listitem" className="flex min-w-0">
      {element}
    </div>
  ) : (
    element
  )
}

function ChangesItemIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="changes-item-icon"
      aria-hidden="true"
      className={cn("pk-changes-item-icon flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/**
 * A path split in two: the directory faded, the file name in weight. The directory gives way
 * first, then the name, so a deep path never pushes the row past its card. The whole path is
 * the title.
 */
function ChangesPath({
  path,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & { path: string }) {
  const slash = path.lastIndexOf("/")
  const dir = slash >= 0 ? path.slice(0, slash + 1) : ""
  const name = slash >= 0 ? path.slice(slash + 1) : path
  return (
    <span
      data-slot="changes-path"
      title={path}
      className={cn("pk-changes-path flex min-w-0 flex-1 items-baseline font-mono", className)}
      {...props}
    >
      {dir && <span className="pk-changes-path-dir min-w-0 shrink-[9999] truncate">{dir}</span>}
      <span className="pk-changes-path-name min-w-0 truncate">{name}</span>
    </span>
  )
}

/** Lines added and removed: `+12 −3`. A zero side is left out. */
function ChangesStat({
  additions = 0,
  deletions = 0,
  className,
  ...props
}: React.ComponentProps<"span"> & { additions?: number; deletions?: number }) {
  return (
    <span
      data-slot="changes-stat"
      className={cn("pk-changes-stat flex shrink-0 items-center font-mono tabular-nums", className)}
      {...props}
    >
      {additions > 0 && <span className="pk-changes-stat-added">+{additions.toLocaleString("en-US")}</span>}
      {deletions > 0 && <span className="pk-changes-stat-removed">−{deletions.toLocaleString("en-US")}</span>}
    </span>
  )
}

/** What a press on the row does ("Preview"), in words at its end. */
function ChangesItemHint({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="changes-item-hint"
      aria-hidden="true"
      className={cn("pk-changes-item-hint shrink-0", className)}
      {...props}
    />
  )
}

export {
  Changes,
  ChangesHeader,
  ChangesTitle,
  ChangesAction,
  ChangesList,
  ChangesItem,
  ChangesItemIcon,
  ChangesPath,
  ChangesStat,
  ChangesItemHint,
}
