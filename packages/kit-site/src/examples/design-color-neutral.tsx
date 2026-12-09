"use client"

import { CircleAlertIcon } from "lucide-react"

import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignColorNeutral() {
  return (
    <ItemGroup className="w-full max-w-sm rounded-xl border">
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Fix the flaky upload test</ItemTitle>
          <ItemDescription>Running · 4 min</ItemDescription>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <Item size="sm">
        <ItemMedia variant="icon">
          <CircleAlertIcon className="text-warning" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Migrate the docs site</ItemTitle>
          <ItemDescription className="text-[color-mix(in_oklab,var(--warning)_70%,var(--foreground))]">Waiting for approval</ItemDescription>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Nightly dependency audit</ItemTitle>
          <ItemDescription>Done · 12:40</ItemDescription>
        </ItemContent>
      </Item>
    </ItemGroup>
  )
}
