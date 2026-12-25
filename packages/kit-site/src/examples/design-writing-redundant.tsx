"use client"

import { WritingSample } from "../site/writing-sample"

const cards = [
  { title: "Machines", description: "Where sessions run." },
  { title: "Models", description: "The models your agents can use." },
]

export function DesignWritingRedundant() {
  return (
    <WritingSample
      cards={cards}
      item={{ title: "Dependency audit", description: "Done · 02:00" }}
      action="Move to Storage"
      answer="Chat moved successfully"
    />
  )
}
