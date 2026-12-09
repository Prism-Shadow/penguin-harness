"use client"

import { Badge, Button, Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignLongClip() {
  return (
    <div className="flex w-64 flex-col gap-4">
      <Item variant="outline" size="sm">
        <ItemContent>
          <ItemTitle className="whitespace-nowrap">Refactor the billing reconciliation pipeline for multi-currency ledgers</ItemTitle>
          <ItemDescription className="whitespace-nowrap">~/work/penguin/packages/kit-site/src/examples/reconciliation-ledger-fixtures.json</ItemDescription>
        </ItemContent>
        <ItemActions className="min-w-0 shrink">
          <Badge variant="secondary" className="max-w-5 min-w-0 shrink">
            <span className="truncate">1.2k</span>
          </Badge>
        </ItemActions>
      </Item>
      <Button variant="outline" className="w-full">
        <span className="truncate">Allow every command in packages/kit-site/scripts</span>
      </Button>
    </div>
  )
}
