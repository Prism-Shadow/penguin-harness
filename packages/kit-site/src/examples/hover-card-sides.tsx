import { Button } from "@prismshadow/penguin-kit"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

const HOVER_CARD_SIDES = [
  { side: "top", label: "Top" },
  { side: "right", label: "Right" },
  { side: "bottom", label: "Bottom" },
  { side: "left", label: "Left" },
] as const

export function HoverCardSides() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {HOVER_CARD_SIDES.map(({ side, label }) => (
        <HoverCard key={side}>
          <HoverCardTrigger
            delay={100}
            closeDelay={100}
            render={<Button variant="outline" />}
          >
            {label}
          </HoverCardTrigger>
          <HoverCardContent side={side}>
            <div className="flex flex-col gap-1">
              <h4 className="font-medium">{machines.buildBox.name}</h4>
              <p className="text-muted-foreground">{`${machines.buildBox.meta.en.split(" · ")[0]} · ${machines.buildBox.sessions} sessions running`}</p>
            </div>
          </HoverCardContent>
        </HoverCard>
      ))}
    </div>
  )
}
