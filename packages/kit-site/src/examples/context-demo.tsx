"use client"

import {
  Context,
  ContextCacheUsage,
  ContextContent,
  ContextContentBody,
  ContextContentFooter,
  ContextContentHeader,
  ContextInputUsage,
  ContextOutputUsage,
  ContextReasoningUsage,
  ContextTrigger,
} from "@prismshadow/penguin-kit"

import { contextWindowK, sessionCost, sessions, usd } from "../blocks/demo-data"

const usage = {
  inputTokens: 61_200,
  outputTokens: 14_900,
  reasoningTokens: 6_400,
  cachedInputTokens: 1_800,
}

export function ContextDemo() {
  return (
    // Where it usually sits: in a composer's footer, beside the model.
    <div className="flex w-full max-w-md items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
      <span className="text-muted-foreground min-w-0 flex-1 truncate">Claude Sonnet 5.5 · This Mac</span>
      <Context usedTokens={84_300} maxTokens={contextWindowK * 1000} usage={usage}>
        <ContextTrigger />
        <ContextContent side="bottom">
          <ContextContentHeader />
          <ContextContentBody>
            <ContextInputUsage />
            <ContextOutputUsage />
            <ContextReasoningUsage />
            <ContextCacheUsage />
          </ContextContentBody>
          <ContextContentFooter>
            <span>Cost so far</span>
            <span className="text-foreground">{usd(sessionCost(sessions.fixFlaky))}</span>
          </ContextContentFooter>
        </ContextContent>
      </Context>
    </div>
  )
}
