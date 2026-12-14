import { TerminalIcon } from "lucide-react"

import { CodeBlock, CodeBlockContent, TraceTarget } from "@prismshadow/penguin-kit"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { migrateRun, toolTimes } from "../blocks/demo-data"

// The Field migration's commands on build-box-02.
export function ToolStates() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <TerminalIcon />
            </TraceIcon>
            <TraceTitle>Ran</TraceTitle>
            <TraceTarget code>git status --short</TraceTarget>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>
              {` M packages/kit/src/components/field.tsx
 M packages/web/src/settings/page.tsx
?? packages/kit/test/field.test.tsx`}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status="error">
            <TraceIcon>
              <TerminalIcon />
            </TraceIcon>
            <TraceTitle>Failed to run</TraceTitle>
            <TraceTarget code>{migrateRun.timedOut}</TraceTarget>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>
              {`Command timed out after ${toolTimes.timeoutSeconds} seconds.`}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <TraceLine>
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Denied</TraceTitle>
        <TraceTarget code>{migrateRun.denied}</TraceTarget>
      </TraceLine>
      <TraceLine status="running">
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Running</TraceTitle>
        <TraceTarget code>pnpm test</TraceTarget>
      </TraceLine>
    </Trace>
  )
}
