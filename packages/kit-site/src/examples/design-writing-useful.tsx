"use client"

import { WritingSample } from "../site/writing-sample"

const cards = [
  { title: "Machines", description: "1 offline" },
  { title: "Models", description: "3 available" },
]

export function DesignWritingUseful() {
  return (
    <WritingSample
      cards={cards}
      item={{ title: "Dependency audit", description: "Done · 02:00" }}
      action="Archive"
      answer="Archived “Dependency audit”"
    />
  )
}
