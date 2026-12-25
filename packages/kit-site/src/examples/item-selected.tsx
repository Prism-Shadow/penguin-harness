"use client"

import * as React from "react"

import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit"

const places = [
  { name: "This Mac", hint: "Files stay here" },
  { name: "Build server", hint: "Runs while your Mac sleeps" },
]

export function ItemSelected() {
  const [chosen, setChosen] = React.useState(places[0].name)
  return (
    <ItemGroup aria-label="Where it runs" className="w-full max-w-sm">
      {places.map(({ name, hint }) => (
        <Item
          key={name}
          size="sm"
          selected={chosen === name}
          render={<button type="button" aria-pressed={chosen === name} onClick={() => setChosen(name)} />}
        >
          <ItemContent>
            <ItemTitle>{name}</ItemTitle>
            <ItemDescription>{hint}</ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
