"use client"

import * as React from "react"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import { CheckIcon } from "lucide-react"
import { part } from "../lib/part"
import { cn } from "../lib/utils"

const OptionListContext = React.createContext(false)

/**
 * Answers to pick from, one to a full-width row with a rule over each: the body of a Card that asks
 * something. A press picks at once (`onValueChange`), so the arrow keys only move between the rows;
 * with `multiple` each press adds or takes away. For a choice inside a form use RadioGroup, for
 * several questions in a row Questionnaire.
 */
function OptionList({ className, multiple = false, ...props }: ToggleGroupPrimitive.Props) {
  return (
    <OptionListContext.Provider value={multiple}>
      <ToggleGroupPrimitive
        data-slot="option-list"
        orientation="vertical"
        multiple={multiple}
        className={cn("group/option-list -mb-(--card-spacing) flex min-w-0 flex-col", className)}
        {...props}
      />
    </OptionListContext.Provider>
  )
}

/**
 * One answer: its mark (a disc, or a box in a `multiple` list), then the title and what follows
 * from it. `icon` takes the mark's place on a row that is not an answer of its own, such as
 * "Other…". A list that can no longer be answered keeps its picked row in full ink.
 */
function OptionListItem({
  className,
  children,
  icon,
  ...props
}: TogglePrimitive.Props & { icon?: React.ReactNode }) {
  const multiple = React.useContext(OptionListContext)
  return (
    <TogglePrimitive
      data-slot="option-list-item"
      className={cn(
        "group/option flex w-full min-w-0 items-start gap-3 border-t px-4 py-3 text-start text-sm outline-none select-none",
        "hover:bg-accent active:bg-accent-pressed focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        "data-disabled:pointer-events-none data-disabled:not-data-pressed:text-muted-foreground",
        className
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        data-slot="option-list-mark"
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4",
          icon === undefined &&
            "border border-control-edge text-transparent group-data-disabled/option:border-border group-data-pressed/option:border-control-on group-data-pressed/option:bg-control-on group-data-pressed/option:text-control-on-foreground [&>svg]:size-3",
          icon === undefined && (multiple ? "rounded-xs" : "rounded-full")
        )}
      >
        {icon ?? (multiple ? <CheckIcon /> : <span className="size-1.5 rounded-full bg-current" />)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</span>
    </TogglePrimitive>
  )
}

/** The answer in a few words; a Badge or a word after it stays on the line. */
const OptionListTitle = part("span", "pk-option-list-title", "flex min-w-0 flex-wrap items-baseline gap-x-2 leading-5 wrap-break-word")

/** What picking it means, in one line. */
const OptionListDescription = part("span", "pk-option-list-description", "text-xs text-muted-foreground wrap-break-word")

export { OptionList, OptionListItem, OptionListTitle, OptionListDescription }
