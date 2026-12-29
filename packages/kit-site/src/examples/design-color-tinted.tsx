"use client"

import * as React from "react"

import { cn, Item, ItemContent, ItemDescription, ItemGroup, ItemSeparator, ItemTitle } from "@prismshadow/penguin-kit"

// ui-allow fixed-color: the mistake this picture shows
const runs = [
  {
    title: "Bump Base UI to 1.6",
    note: "Failed · yesterday 18:40",
    row: cn("border-l-red-500 bg-red-100 dark:bg-red-950/50"),
    text: cn("text-red-700 dark:text-red-300"),
  },
  {
    title: "Fix flaky e2e in session list",
    note: "Waiting for approval · 8 min",
    row: cn("border-l-amber-500 bg-amber-100 dark:bg-amber-950/50"),
    text: cn("text-amber-700 dark:text-amber-300"),
  },
  {
    title: "Draft release notes for 0.3",
    note: "Done · 10:16",
    row: cn("border-l-green-500"),
    text: cn("text-green-700 dark:text-green-300"),
  },
]

/** What not to do: the states tint whole rows and the list. */
export function DesignColorTinted() {
  return (
    // ui-allow hand-frame, fixed-color: the mistake this picture shows
    <ItemGroup className="w-full max-w-sm rounded-xl border border-blue-300 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/40">
      {runs.map((run, i) => (
        <React.Fragment key={run.title}>
          {i > 0 ? <ItemSeparator /> : null}
          {/* ui-allow hand-frame: the mistake this picture shows */}
          <Item size="sm" className={cn("border-l-4", run.row)}>
            <ItemContent>
              <ItemTitle lines={2}>{run.title}</ItemTitle>
              <ItemDescription className={run.text}>{run.note}</ItemDescription>
            </ItemContent>
          </Item>
        </React.Fragment>
      ))}
    </ItemGroup>
  )
}
