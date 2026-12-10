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

import { sessions } from "../blocks/demo-data"

// The flaky-e2e session's spec, and the Field migration's test file.
const listSpec = sessions.fixFlaky.files![1]
const fieldTest = sessions.migrate.files![2].path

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
            <TraceDescription>3 steps</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            <Reasoning duration={8}>
              <ReasoningTrigger />
              <ReasoningContent>The test checks the selection before the list has reloaded.</ReasoningContent>
            </Reasoning>
            <Tool>
              <ToolHeader>
                <ToolTitle>Read <code className="font-mono">{listSpec.path}</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Edited <code className="font-mono">{listSpec.path}</code></ToolTitle>
                <ToolDescription>
                  +{listSpec.added} −{listSpec.removed}
                </ToolDescription>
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
            <TraceTitle>Running <code className="font-mono">pnpm test</code></TraceTitle>
            <TraceDescription>step 3, 41s</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran <code className="font-mono">pnpm install</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran <code className="font-mono">pnpm build</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool state="input-available">
              <ToolHeader>
                <ToolTitle>Running <code className="font-mono">pnpm test</code></ToolTitle>
              </ToolHeader>
              <ToolContent>
                <ToolOutput output={`✓ ${fieldTest} (3 tests)`} />
              </ToolContent>
            </Tool>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
