"use client"

import * as React from "react"
import { BotIcon, ChevronDownIcon, FolderIcon, MonitorIcon, ShieldIcon } from "lucide-react"

import {
  Button,
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  PromptInputTray,
  PromptInputTrayBar,
  StatusDot,
} from "@prismshadow/penguin-kit"

const permissions = [
  { value: "ask", label: "Ask first" },
  { value: "workspace", label: "Workspace write" },
  { value: "full", label: "Full access" },
]

export function PromptInputTrayDemo() {
  const [permission, setPermission] = React.useState("workspace")
  return (
    <div className="mx-auto w-full max-w-3xl py-6">
      <PromptInputTray>
        <PromptInputTrayBar>
          <Button variant="ghost" size="sm">
            <BotIcon />
            Docs Expert
            <ChevronDownIcon />
          </Button>
          <Button variant="ghost" size="sm">
            <FolderIcon />
            docs-site
            <ChevronDownIcon />
          </Button>
          <span aria-hidden className="flex-1" />
          <Button variant="ghost" size="sm" aria-label="This machine, connected">
            <MonitorIcon />
            This machine
            <StatusDot status="success" className="size-1.5" />
            <ChevronDownIcon />
          </Button>
        </PromptInputTrayBar>
        <PromptInput variant="raised" onSubmit={() => {}}>
          <PromptInputBody>
            <PromptInputTextarea placeholder="Ask the agent to do something…" />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <PromptInputActionMenu>
                <PromptInputActionMenuTrigger />
                <PromptInputActionMenuContent>
                  <PromptInputActionAddAttachments />
                </PromptInputActionMenuContent>
              </PromptInputActionMenu>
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
            </PromptInputTools>
            <PromptInputSubmit />
          </PromptInputFooter>
        </PromptInput>
      </PromptInputTray>
    </div>
  )
}
