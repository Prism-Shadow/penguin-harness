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

// The waiting session's context, from the shared demo data.
const context = sessions.fixFlaky.context!
const usage = {
  inputTokens: context.input,
  outputTokens: context.output,
  reasoningTokens: context.reasoning,
  cachedInputTokens: context.cached,
}
const used = context.input + context.output + context.reasoning + context.cached

export function ContextDemo() {
  return (
    // Where it usually sits: in a composer's footer, beside the model.
    <div className="flex w-full max-w-md items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
      <span className="text-muted-foreground min-w-0 flex-1 truncate">Claude Sonnet 5.5 · This machine</span>
      <Context usedTokens={used} maxTokens={contextWindowK * 1000} usage={usage}>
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
