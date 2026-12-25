"use client"

import * as React from "react"

import { ColorSwatch, ColorSwatches, Field, FieldLabel } from "@prismshadow/penguin-kit"

// ui-allow fixed-color: the colours a person chooses from
const accents = [
  { value: "glacier", color: "oklch(0.62 0.14 248)", name: "Glacier" },
  { value: "teal", color: "oklch(0.64 0.11 195)", name: "Teal" },
  { value: "violet", color: "oklch(0.6 0.15 292)", name: "Violet" },
  { value: "magenta", color: "oklch(0.62 0.17 340)", name: "Magenta" },
  { value: "slate", color: "oklch(0.55 0.03 258)", name: "Slate" },
]

export default function ColorSwatchesDemo() {
  const [accent, setAccent] = React.useState("glacier")
  return (
    <Field className="w-auto">
      <FieldLabel id="accent-label">Accent</FieldLabel>
      <ColorSwatches value={accent} onValueChange={setAccent} aria-labelledby="accent-label">
        {accents.map((a) => (
          <ColorSwatch key={a.value} value={a.value} color={a.color} aria-label={a.name} />
        ))}
      </ColorSwatches>
    </Field>
  )
}
