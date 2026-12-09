import * as React from "react"

import { backgroundArt, BackgroundHero, BackgroundThumb } from "./background"
import { costArt, CostHero, CostThumb } from "./cost"
import { interruptingArt, InterruptingHero, InterruptingThumb } from "./interrupting"
import { modesArt, ModesHero, ModesThumb } from "./modes"
import { planArt, PlanHero, PlanThumb } from "./plan"
import { provenanceArt, ProvenanceHero, ProvenanceThumb } from "./provenance"
import { reviewArt, ReviewHero, ReviewThumb } from "./review"
import { streamingArt, StreamingHero, StreamingThumb } from "./streaming"
import { toolCallsArt, ToolCallsHero, ToolCallsThumb } from "./tool-calls"

/**
 * The Agent group's pattern pictures, merged into pattern-art.tsx's heroes, do and don't pictures
 * and /patterns thumbnails. One file per page, keyed by the page's slug.
 */
export const agentHeroes: Record<string, () => React.ReactNode> = {
  "agent-provenance": ProvenanceHero,
  "streaming-output": StreamingHero,
  "tool-calls": ToolCallsHero,
  "permission-modes": ModesHero,
  "plan-preview": PlanHero,
  "background-tasks": BackgroundHero,
  interrupting: InterruptingHero,
  "review-and-undo": ReviewHero,
  "cost-and-usage": CostHero,
}

export const agentArt: Record<string, () => React.ReactNode> = {
  ...provenanceArt,
  ...streamingArt,
  ...toolCallsArt,
  ...modesArt,
  ...planArt,
  ...backgroundArt,
  ...interruptingArt,
  ...reviewArt,
  ...costArt,
}

export const agentThumbs: Record<string, () => React.ReactNode> = {
  "agent-provenance": ProvenanceThumb,
  "streaming-output": StreamingThumb,
  "tool-calls": ToolCallsThumb,
  "permission-modes": ModesThumb,
  "plan-preview": PlanThumb,
  "background-tasks": BackgroundThumb,
  interrupting: InterruptingThumb,
  "review-and-undo": ReviewThumb,
  "cost-and-usage": CostThumb,
}
