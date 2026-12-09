"use client"

import { Badge, Button, Item, ItemActions, ItemContent, ItemDescription, ItemTitle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

const title = "Refactor the billing reconciliation pipeline for multi-currency ledgers"

export function DesignLongWrap() {
  return (
    <div className="flex w-64 flex-col gap-4 pt-12">
      <Item variant="outline" size="sm">
        <ItemContent>
          {/* Open on load to show it; it repeats the title, so screen readers skip it. */}
          <Tooltip defaultOpen>
            <TooltipTrigger render={<ItemTitle className="block truncate" />}>{title}</TooltipTrigger>
            <TooltipContent aria-hidden className="max-w-60">
              {title}
            </TooltipContent>
          </Tooltip>
          <ItemDescription className="line-clamp-none wrap-anywhere">~/work/penguin/packages/kit-site/src/examples/reconciliation-ledger-fixtures.json</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Badge variant="secondary">1.2k</Badge>
        </ItemActions>
      </Item>
      <Button variant="outline">Allow every command in packages/kit-site/scripts</Button>
    </div>
  )
}
