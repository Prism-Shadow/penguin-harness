"use client"

import {
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputAttachments,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@prismshadow/penguin-kit"

const draft = [
  new File(["# Release notes\n"], "release-notes.md", { type: "text/markdown" }),
  new File([new Uint8Array(48_000)], "session-export.json", { type: "application/json" }),
]

export function PromptInputAttachmentsDemo() {
  return (
    <div className="mx-auto w-full max-w-lg py-6">
      <PromptInput defaultFiles={draft} accept="text/*,application/json,image/*">
        <PromptInputHeader>
          <PromptInputAttachments />
        </PromptInputHeader>
        <PromptInputTextarea placeholder="Drop or paste files, or add them from the menu" />
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
          </PromptInputTools>
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
