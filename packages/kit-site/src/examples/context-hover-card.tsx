"use client"

import {
  Button,
  formatTokenCount as formatTokens,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Progress,
} from "@prismshadow/penguin-kit"

import { contextWindowK, sessions } from "../blocks/demo-data"

// The session in the Context demo (Fix flaky e2e in session list), against the model’s window.
const usage = { ...sessions.fixFlaky.context!, limit: contextWindowK * 1000 }

const used = usage.input + usage.output + usage.reasoning + usage.cached
const percent = Math.round((used / usage.limit) * 100)

const rows = [
  { label: "Input", value: usage.input },
  { label: "Output", value: usage.output },
  { label: "Reasoning", value: usage.reasoning },
  { label: "Cache", value: usage.cached },
]

export function ContextHoverCard() {
  return (
    <div className="flex justify-center py-12">
      <HoverCard>
        <HoverCardTrigger
          render={<Button variant="outline" size="sm" />}
        >
          {percent}% context
        </HoverCardTrigger>
        <HoverCardContent className="flex w-64 flex-col gap-3">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">Context</span>
            <span className="text-muted-foreground">
              {formatTokens(used)} / {formatTokens(usage.limit)}
            </span>
          </div>
          <Progress value={percent} aria-label="Context used" />
          <div className="flex flex-col gap-1 text-sm">
            {rows.map((row) => (
              <div key={row.label} className="flex justify-between gap-3">
                <span className="text-muted-foreground">{row.label}</span>
                <span>{formatTokens(row.value)}</span>
              </div>
            ))}
          </div>
        </HoverCardContent>
      </HoverCard>
    </div>
  )
}
