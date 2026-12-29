"use client"

import * as React from "react"

import { Badge, Button, Item, ItemContent, ItemDescription, ItemTitle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

const title = "Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18"
const path = "~/Developer/penguin-harness/packages/desktop/build/windows-program-directory.nsh"

/** A path offers a line break after each slash, so it breaks between folders, not inside a name. */
function Path({ children }: { children: string }) {
  return children.split("/").map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 ? (
        <>
          /<wbr />
        </>
      ) : null}
      {part}
    </React.Fragment>
  ))
}

export function DesignLongWrap() {
  return (
    <div className="flex w-full max-w-64 flex-col gap-4 pt-12">
      <Item variant="outline" size="sm">
        <ItemContent>
          <div className="flex min-w-0 items-center gap-2">
            {/* Open on load to show it; it repeats the title, so screen readers skip it. */}
            <Tooltip defaultOpen>
              <TooltipTrigger render={<ItemTitle className="block min-w-0 flex-1 truncate" />}>{title}</TooltipTrigger>
              <TooltipContent aria-hidden className="max-w-60">
                {title}
              </TooltipContent>
            </Tooltip>
            <Badge variant="secondary" className="shrink-0">
              +18
            </Badge>
          </div>
          <ItemDescription className="line-clamp-none wrap-anywhere">
            <Path>{path}</Path>
          </ItemDescription>
        </ItemContent>
      </Item>
      <Button variant="outline">Allow every command in packages/kit-site/scripts</Button>
    </div>
  )
}
