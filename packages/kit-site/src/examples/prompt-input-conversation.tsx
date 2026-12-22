"use client"

import { BotIcon, FolderIcon, MonitorIcon, ShieldIcon } from "lucide-react"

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
  PromptInputAttachments,
  PromptInputBody,
  PromptInputDetails,
  PromptInputExpand,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

export function PromptInputConversationDemo() {
  return (
    // The stage keeps some height of its own, so a growing box moves nothing above it.
    <div className="mx-auto flex min-h-72 w-full max-w-3xl flex-col justify-end py-6">
      <PromptInput variant="raised" inline onSubmit={() => {}}>
        <PromptInputHeader>
          <PromptInputAttachments />
        </PromptInputHeader>
        <PromptInputBody>
          <PromptInputTextarea hints={["Ask the agent to do something, / for commands", "Ask the agent…", "Message"]} />
        </PromptInputBody>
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
        <PromptInputExpand />
      </PromptInput>
      <PromptInputDetails>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" />}>
            <BotIcon />
            <span data-leave="2">Docs Expert</span>
          </TooltipTrigger>
          <TooltipContent>Agent: Docs Expert</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" data-shorten="4" />}>
            <FolderIcon />
            <span data-leave="5" className="min-w-0 truncate">
              quarterly-report-drafts
            </span>
          </TooltipTrigger>
          <TooltipContent>~/work/quarterly-report-drafts</TooltipContent>
        </Tooltip>
        <Tooltip>
          {/* A plain span is only read. */}
          <TooltipTrigger render={<span />}>
            <MonitorIcon aria-hidden />
            <span data-leave="1">build-server</span>
          </TooltipTrigger>
          <TooltipContent>Machine: build-server</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" />}>
            <ShieldIcon />
            <span data-leave="3">Ask first</span>
          </TooltipTrigger>
          <TooltipContent>Permission: Ask first</TooltipContent>
        </Tooltip>
        {/* `ms-auto` starts the far end: what answers, and the context left. */}
        <Button variant="ghost" className="ms-auto">
          Opus 5.5
        </Button>
        <Context usedTokens={41_000} maxTokens={128_000}>
          <ContextTrigger />
          <ContextContent>
            <ContextContentHeader />
            <ContextContentBody />
          </ContextContent>
        </Context>
      </PromptInputDetails>
    </div>
  )
}
