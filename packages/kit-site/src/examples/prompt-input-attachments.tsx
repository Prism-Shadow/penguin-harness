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

import { versions } from "../blocks/demo-data"

// The release notes of the version the app runs, and the checklist of the next release.
const draft = [
  new File([new Uint8Array(6_200)], `release-notes-${versions.app}.md`, { type: "text/markdown" }),
  new File([new Uint8Array(2_400)], `release-checklist-${versions.nextRelease}.md`, { type: "text/markdown" }),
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
