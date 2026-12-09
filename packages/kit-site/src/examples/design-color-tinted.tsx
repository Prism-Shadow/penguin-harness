"use client"

import { Item, ItemContent, ItemDescription, ItemGroup, ItemSeparator, ItemTitle } from "@prismshadow/penguin-kit"

export function DesignColorTinted() {
  return (
    <ItemGroup className="w-full max-w-sm rounded-xl border border-blue-300 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/40">
      <Item size="sm" className="border-l-4 border-l-blue-500">
        <ItemContent>
          <ItemTitle>Fix the flaky upload test</ItemTitle>
          <ItemDescription className="text-blue-700 dark:text-blue-300">Running · 4 min</ItemDescription>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <Item size="sm" className="border-l-4 border-l-amber-500 bg-amber-100 dark:bg-amber-950/50">
        <ItemContent>
          <ItemTitle>Migrate the docs site</ItemTitle>
          <ItemDescription className="text-amber-700 dark:text-amber-300">Waiting for approval</ItemDescription>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <Item size="sm" className="border-l-4 border-l-green-500">
        <ItemContent>
          <ItemTitle>Nightly dependency audit</ItemTitle>
          <ItemDescription className="text-green-700 dark:text-green-300">Done · 12:40</ItemDescription>
        </ItemContent>
      </Item>
    </ItemGroup>
  )
}
