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
    // Where it usually sits: in a composer's footer, beside the model.
    <div className="flex w-full max-w-md items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
      <span className="text-muted-foreground min-w-0 flex-1 truncate">Claude Opus 5.5 · build-box-02</span>
      <Context usedTokens={84_300} maxTokens={200_000} usage={usage}>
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
            <span className="text-foreground">$0.42</span>
          </ContextContentFooter>
        </ContextContent>
      </Context>
    </div>
  )
}
