"use client"

import { Badge, Button, Item, ItemContent, ItemDescription, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignLongClip() {
  return (
    <div className="flex w-full max-w-64 flex-col gap-4">
      <Item variant="outline" size="sm">
        <ItemContent className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <ItemTitle className="min-w-0 shrink overflow-hidden whitespace-nowrap">
              Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18
            </ItemTitle>
            {/* Squeezed to a stub: still a badge, but "+18" is cut to "+1" and reads as a different number. */}
            <Badge variant="secondary" className="w-7 shrink-0 justify-start overflow-hidden">
              <span className="overflow-hidden whitespace-nowrap">+18</span>
            </Badge>
          </div>
          <ItemDescription className="whitespace-nowrap">~/Developer/penguin-harness/packages/desktop/build/windows-program-directory.nsh</ItemDescription>
        </ItemContent>
      </Item>
      <Button variant="outline" className="w-full">
        <span className="truncate">Allow every command in packages/kit-site/scripts</span>
      </Button>
    </div>
  )
}
