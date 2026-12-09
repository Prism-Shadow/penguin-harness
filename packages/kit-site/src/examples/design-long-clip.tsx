"use client"

import { Badge, Button, Item, ItemActions, ItemContent, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignLongClip() {
  return (
    <div className="flex w-64 flex-col gap-4">
      <Button variant="outline" className="w-full">
        <span className="truncate">Allow every command in packages/kit-site/scripts</span>
      </Button>
      <Item variant="outline" size="sm">
        <ItemContent>
          <ItemTitle className="whitespace-nowrap">Refactor the billing reconciliation pipeline for multi-currency ledgers</ItemTitle>
        </ItemContent>
        <ItemActions className="min-w-0 shrink">
          <Badge variant="secondary" className="max-w-7 min-w-0 shrink">
            <span className="truncate">Waiting</span>
          </Badge>
        </ItemActions>
      </Item>
    </div>
  )
}
