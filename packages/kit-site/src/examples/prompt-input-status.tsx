"use client"

import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputStatus,
} from "@prismshadow/penguin-kit"

const statuses: PromptInputStatus[] = ["ready", "submitted", "streaming", "error"]

export function PromptInputStatusDemo() {
  return (
    <div className="mx-auto grid w-full max-w-lg gap-3 py-6">
      {statuses.map((status) => (
        <PromptInput key={status}>
          <PromptInputTextarea
            defaultValue={status === "ready" ? "" : "Summarize the failing tests"}
            placeholder="Ask anything"
            className="min-h-0"
          />
          <PromptInputFooter>
            <PromptInputTools>
              <span className="text-muted-foreground px-1 text-xs">{status}</span>
            </PromptInputTools>
            <PromptInputSubmit status={status} onStop={() => {}} />
          </PromptInputFooter>
        </PromptInput>
      ))}
    </div>
  )
}
