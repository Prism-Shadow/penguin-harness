"use client"

import * as React from "react"
import { BotIcon, ChevronDownIcon, FolderIcon, MonitorIcon, PanelRightOpenIcon, ShieldIcon } from "lucide-react"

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
  Toggle,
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
        {/* On a narrow tray the Agent and the machine show their marks alone (their names stay
            the accessible names) and the workspace name truncates first. */}
        <PromptInputTrayBar className="@container/tray">
          <Button variant="ghost" size="sm" aria-label="Agent: Docs Expert">
            <BotIcon />
            <span className="@max-[26rem]/tray:hidden">Docs Expert</span>
            <ChevronDownIcon />
          </Button>
          <Button variant="ghost" size="sm" className="min-w-0 shrink">
            <FolderIcon />
            <span className="min-w-0 truncate">docs-site</span>
            <ChevronDownIcon />
          </Button>
          {/* A toggle sits in the bar as a picker does: pressed, it takes the accent wash. */}
          <Toggle size="sm">
            <PanelRightOpenIcon />
            <span className="@max-[26rem]/tray:sr-only">Files</span>
          </Toggle>
          <span aria-hidden className="min-w-2 flex-1" />
          <Button variant="ghost" size="sm" aria-label="This machine, connected">
            <MonitorIcon />
            <span className="@max-[26rem]/tray:hidden">This machine</span>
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
