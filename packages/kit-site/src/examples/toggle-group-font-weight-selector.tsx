"use client"

import * as React from "react"

import { cn, Field, FieldLabel, ToggleGroup, ToggleGroupItem } from "@prismshadow/penguin-kit"

const weights = [
  { value: "light", name: "Light", className: "font-light" },
  { value: "normal", name: "Normal", className: "font-normal" },
  { value: "medium", name: "Medium", className: "font-medium" },
  { value: "bold", name: "Bold", className: "font-bold" },
]

export function ToggleGroupFontWeightSelector() {
  const [fontWeight, setFontWeight] = React.useState("normal")
  return (
    <Field>
      <FieldLabel>Font weight</FieldLabel>
      <ToggleGroup
        value={[fontWeight]}
        onValueChange={(value) => setFontWeight(value[0])}
        variant="outline"
        spacing={2}
        size="lg"
        className="w-full"
      >
        {weights.map(({ value, name, className }) => (
          // ui-allow hand-resized: a tile in a size of its own, which this example shows
          <ToggleGroupItem key={value} value={value} className="flex h-16 max-w-16 min-w-0 flex-1 flex-col items-center justify-center rounded-xl">
            <span aria-hidden="true" className={cn("text-2xl leading-none", className)}>
              Aa
            </span>
            <span className="text-xs text-muted-foreground">{name}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  )
}
