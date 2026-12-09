import { CircleCheckIcon, LoaderCircleIcon } from "lucide-react"

import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Tool,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolOutput,
  ToolTitle,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

export function TraceActivityGroup() {
  return (
    <Trace className="max-w-md">
      {/* A settled run of steps folds under one head: what happened and how long it took. */}
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <CircleCheckIcon />
            </TraceIcon>
            <TraceTitle>Worked for 1m 12s</TraceTitle>
            <TraceDescription>5 steps</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            <Reasoning duration={8}>
              <ReasoningTrigger />
              <ReasoningContent>The cache key includes the commit hash.</ReasoningContent>
            </Reasoning>
            <Tool>
              <ToolHeader>
                <ToolTitle>Read scripts/optimize-images.ts</ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Edited scripts/optimize-images.ts</ToolTitle>
                <ToolDescription>+4 −2</ToolDescription>
              </ToolHeader>
            </Tool>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {/* While it runs, the head names the current step: the compact form of a work group. */}
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceIcon>
              <LoaderCircleIcon className="animate-spin" />
            </TraceIcon>
            <TraceTitle>Running pnpm test</TraceTitle>
            <TraceDescription>step 3, 41s</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran pnpm install</ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran pnpm build</ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool state="input-available">
              <ToolHeader>
                <ToolTitle>Running pnpm test</ToolTitle>
              </ToolHeader>
              <ToolContent>
                <ToolOutput output="✓ 182 passed" />
              </ToolContent>
            </Tool>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
