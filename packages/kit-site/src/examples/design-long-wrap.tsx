"use client"

import { Badge, Button, Item, ItemActions, ItemContent, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignLongWrap() {
  return (
    <div className="flex w-64 flex-col gap-4">
      <Button variant="outline">Allow every command in packages/kit-site/scripts</Button>
      <Item variant="outline" size="sm">
        <ItemContent>
          <ItemTitle>Refactor the billing reconciliation pipeline for multi-currency ledgers</ItemTitle>
        </ItemContent>
        <ItemActions>
          <Badge variant="secondary">Waiting</Badge>
        </ItemActions>
      </Item>
    </div>
  )
}
