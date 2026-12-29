"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { part } from "../lib/part"
import { useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/**
 * Cards in columns, one column for each stage. It fills the height it is given: each column scrolls
 * by itself, so the other stages stay in reach however long one is. Inside a PageFrameBleed the
 * columns go on past the page's edge where they do not all fit.
 */
const Board = part("div", "pk-board", "flex h-full items-start gap-3")

/**
 * A stage: a quiet ground that tells its flat cards apart. `empty` leaves its title alone, in a
 * narrow place without a ground. While a card is carried, `drop="can"` says that it may be put
 * here and `drop="over"` that it is held over it; both make the column as tall as the board.
 */
function BoardColumn({ empty = false, drop, className, ...props }: React.ComponentProps<"section"> & { empty?: boolean; drop?: "can" | "over" }) {
  return (
    <section
      data-slot="board-column"
      data-empty={empty ? "" : undefined}
      data-drop={drop}
      className={cn(
        "flex max-h-full snap-start flex-col rounded-xl",
        empty ? "flex-none" : "max-w-88 min-w-44 flex-1",
        (!empty || drop !== undefined) && "bg-surface",
        drop !== undefined && "h-full",
        drop === "over" && "bg-accent",
        className
      )}
      {...props}
    />
  )
}

/** The stage's name and its count, alike on every column. */
const BoardColumnHeader = part("header", "pk-board-column-header", "flex h-9 flex-none items-center gap-2 px-3.5 text-sm whitespace-nowrap")
const BoardColumnTitle = part("h2", "pk-board-column-title", "font-medium")
const BoardColumnCount = part("span", "pk-board-column-count", "text-muted-foreground tabular-nums")

/** The cards, which scroll under the header. */
function BoardColumnContent({ className, ref, tabIndex, ...props }: React.ComponentProps<"div">) {
  const scrollRef = useScrollFocusable<HTMLDivElement>(tabIndex)
  const composedRef = useComposedRefs(scrollRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="board-column-content"
      tabIndex={tabIndex}
      className={cn("no-scrollbar flex min-h-0 flex-col gap-1.5 overflow-y-auto rounded-b-xl px-1.5 pb-1.5 [&>*]:flex-none", className)}
      {...props}
    />
  )
}

/**
 * A card: one button, which opens what it stands for. Flat at rest; under the pointer it comes a
 * little nearer, by one wide, faint shadow. `data-lifted` is its place while it is carried.
 */
function BoardCard({ className, render, ...props }: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        "data-slot": "board-card",
        className: cn(
          "flex w-full cursor-pointer flex-col gap-1.5 rounded-lg bg-card px-3 py-2.5 text-start text-sm text-card-foreground outline-none select-none",
          "transition-shadow hover:shadow-lift focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-lifted:opacity-40",
          className
        ),
        ...(render === undefined ? { type: "button" } : {}),
      } as React.ComponentProps<"button">,
      props
    ),
  })
}

/** What holds the card up, under its title, so that all titles stand at one height: an icon and the reason in words. */
const BoardCardNotice = part("span", "pk-board-card-notice", "flex gap-1.5 text-xs wrap-anywhere [&>svg]:h-4 [&>svg]:w-3.5 [&>svg]:flex-none [&>svg]:text-warning-mark")
const BoardCardTitle = part("span", "pk-board-card-title", "font-medium wrap-break-word")
const BoardCardDescription = part("span", "pk-board-card-description", "text-xs text-muted-foreground")

/** The last line: whose it is at the start, BoardCardMeta at the end. */
const BoardCardFooter = part("span", "pk-board-card-footer", "flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground")

/** In the owner's place: it goes on only with the reader's own word. */
const BoardCardAsk = part("span", "pk-board-card-ask", "font-medium text-info")

/** Short facts, each a BoardCardFact. */
const BoardCardMeta = part("span", "pk-board-card-meta", "flex flex-none gap-2 tabular-nums whitespace-nowrap")

/** One fact; `urgent` for the one that says a hand is needed. */
function BoardCardFact({ urgent = false, className, ...props }: React.ComponentProps<"span"> & { urgent?: boolean }) {
  return <span data-slot="board-card-fact" className={cn(urgent && "font-medium text-destructive", className)} {...props} />
}

export {
  Board,
  BoardColumn,
  BoardColumnHeader,
  BoardColumnTitle,
  BoardColumnCount,
  BoardColumnContent,
  BoardCard,
  BoardCardNotice,
  BoardCardTitle,
  BoardCardDescription,
  BoardCardFooter,
  BoardCardAsk,
  BoardCardMeta,
  BoardCardFact,
}
