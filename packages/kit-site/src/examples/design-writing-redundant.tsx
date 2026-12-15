"use client"

import { Button, Card, CardDescription, CardHeader, CardTitle, Item, ItemActions, ItemContent, ItemDescription, ItemTitle, toast } from "@prismshadow/penguin-kit"

export function DesignWritingRedundant() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardTitle>Machines</CardTitle>
            <CardDescription>Where sessions run.</CardDescription>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardTitle>Models</CardTitle>
            <CardDescription>The models your agents can use.</CardDescription>
          </CardHeader>
        </Card>
      </div>
      <Item variant="outline" size="sm" className="flex-col items-start @sm/art:flex-row @sm/art:items-center">
        <ItemContent>
          <ItemTitle>Dependency audit</ItemTitle>
          <ItemDescription>Done · 02:00</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm" onClick={() => toast("Session moved successfully")}>
            Move to Storage
          </Button>
        </ItemActions>
      </Item>
      {/* The toast the button raises, drawn in place so the pair reads without a click. */}
      <div className="bg-popover w-fit max-w-full self-end rounded-2xl px-4 py-3 text-sm font-medium text-pretty shadow-lg ring-1 ring-foreground/10">Session moved successfully</div>
    </div>
  )
}
