"use client"

import { Badge, Button, Item, ItemContent, ItemDescription, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignLongClip() {
  return (
    <div className="flex w-64 flex-col gap-4">
      <Item variant="outline" size="sm">
        <ItemContent className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <ItemTitle className="min-w-0 shrink overflow-hidden whitespace-nowrap">
              Refactor the billing reconciliation pipeline for multi-currency ledgers
            </ItemTitle>
            {/* Squeezed to a stub: still a badge, but "1.2k" is cut to "1." and reads as a different number. */}
            <Badge variant="secondary" className="w-6 shrink-0 justify-start overflow-hidden px-1.5">
              <span className="overflow-hidden whitespace-nowrap">1.2k</span>
            </Badge>
          </div>
          <ItemDescription className="whitespace-nowrap">~/work/penguin/packages/billing/src/reconciliation/fixtures/ledger.json</ItemDescription>
        </ItemContent>
      </Item>
      <Button variant="outline" className="w-full">
        <span className="truncate">Allow every command in packages/kit-site/scripts</span>
      </Button>
    </div>
  )
}
