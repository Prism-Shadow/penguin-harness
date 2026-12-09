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

const usage = {
  inputTokens: 61_200,
  outputTokens: 14_900,
  reasoningTokens: 6_400,
  cachedInputTokens: 1_800,
}

export function ContextDemo() {
  return (
    <Context usedTokens={84_300} maxTokens={200_000} usage={usage}>
      <ContextTrigger />
      <ContextContent>
        <ContextContentHeader />
        <ContextContentBody>
          <ContextInputUsage />
          <ContextOutputUsage />
          <ContextReasoningUsage />
          <ContextCacheUsage />
        </ContextContentBody>
        <ContextContentFooter>
          <span>Cost so far</span>
          <span className="text-foreground">$0.42</span>
        </ContextContentFooter>
      </ContextContent>
    </Context>
  )
}
