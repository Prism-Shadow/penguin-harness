"use client"

import * as React from "react"
import { BotIcon, ChevronDownIcon, FolderIcon, MonitorIcon, ShieldIcon } from "lucide-react"

import {
  Button,
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentHeader,
  ContextTrigger,
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputExtras,
  PromptInputFooter,
  PromptInputPills,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputStack,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Segmented,
  SegmentedItem,
  StatusDot,
} from "@prismshadow/penguin-kit"

const permissions = [
  { value: "ask", label: "Ask first" },
  { value: "workspace", label: "Workspace write" },
  { value: "full", label: "Full access" },
]

export function PromptInputStackDemo() {
  const [state, setState] = React.useState("expanded")
  const [permission, setPermission] = React.useState("workspace")
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-6">
      {/* In an app the conversation decides: read away from its end, an empty composer rests. */}
      <Segmented
        value={state}
        onValueChange={(value) => value && setState(value)}
        aria-label="Composer"
        className="self-center"
      >
        <SegmentedItem value="expanded">Expanded</SegmentedItem>
        <SegmentedItem value="resting">Resting</SegmentedItem>
      </Segmented>
      {/* The stage keeps the open composer's height, so switching moves nothing above it. */}
      <div className="flex min-h-44 flex-col justify-end">
        <PromptInputStack collapsed={state === "resting"}>
          <PromptInputPills className="@container/pills">
            <Button variant="ghost" size="sm" aria-label="Agent: Docs Expert">
              <BotIcon />
              <span className="@max-[26rem]/pills:hidden">Docs Expert</span>
              <ChevronDownIcon />
            </Button>
            <Button variant="ghost" size="sm" className="min-w-0 shrink">
              <FolderIcon />
              <span className="min-w-0 truncate">docs-site</span>
              <ChevronDownIcon />
            </Button>
            {/* A plain span is a read-only capsule. */}
            <span>
              <MonitorIcon aria-hidden />
              <span className="@max-[26rem]/pills:sr-only">This machine</span>
              <StatusDot status="success" className="size-1.5" />
            </span>
            {/* The context gauge closes the row at its far end. */}
            <Context usedTokens={41_000} maxTokens={128_000}>
              <ContextTrigger />
              <ContextContent>
                <ContextContentHeader />
                <ContextContentBody />
              </ContextContent>
            </Context>
          </PromptInputPills>
          <PromptInput variant="raised" onSubmit={() => {}}>
            <PromptInputBody>
              <PromptInputTextarea placeholder="Ask the agent to do something…" className="min-h-0" />
            </PromptInputBody>
            <PromptInputFooter>
              <PromptInputTools>
                <PromptInputActionMenu>
                  <PromptInputActionMenuTrigger />
                  <PromptInputActionMenuContent>
                    <PromptInputActionAddAttachments />
                  </PromptInputActionMenuContent>
                </PromptInputActionMenu>
                <PromptInputExtras>
                  <PromptInputSelect
                    items={permissions}
                    value={permission}
                    onValueChange={(value) => value && setPermission(value)}
                  >
                    <PromptInputSelectTrigger aria-label="Permission">
                      <ShieldIcon />
                      <PromptInputSelectValue />
                    </PromptInputSelectTrigger>
                    <PromptInputSelectContent>
                      {permissions.map((item) => (
                        <PromptInputSelectItem key={item.value} value={item.value}>
                          {item.label}
                        </PromptInputSelectItem>
                      ))}
                    </PromptInputSelectContent>
                  </PromptInputSelect>
                </PromptInputExtras>
              </PromptInputTools>
              <PromptInputSubmit />
            </PromptInputFooter>
          </PromptInput>
        </PromptInputStack>
      </div>
    </div>
  )
}
