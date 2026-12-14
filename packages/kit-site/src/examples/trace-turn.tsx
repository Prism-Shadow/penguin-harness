import {
  BrainIcon,
  ChevronRightIcon,
  FileTextIcon,
  TerminalIcon,
} from "lucide-react"

import { CodeBlock, CodeBlockContent, TraceMeta, TraceTarget } from "@prismshadow/penguin-kit"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { fixFlakyFailure, fixFlakyTurn, sessions } from "../blocks/demo-data"

// The flaky-e2e session's first turn (fixFlakyTurn; 12s is fixFlakyThoughtSeconds): its failing test, and the file the test covers.
const listSpec = sessions.fixFlaky.files![1].path
const listFile = sessions.fixFlaky.files![0].path

const [install, runSpec] = fixFlakyTurn.commands
const TEST_OUTPUT = `FAIL  ${listSpec}
  ✕ ${fixFlakyFailure.test}

Exceeded timeout of ${fixFlakyFailure.timeoutMs} ms for a test.`

export function TraceTurn() {
  return (
    <div className="w-full max-w-sm">
      <TraceCollapsible variant="group" defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>Worked for 2m 4s</TraceTitle>
            <TraceMeta>1 command failed</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted className="flex flex-col gap-2">
          <Trace>
            <TraceCollapsible>
              <TraceCollapsibleTrigger>
                <TraceLine>
                  <TraceIcon>
                    <BrainIcon />
                  </TraceIcon>
                  <TraceTitle>Thought</TraceTitle>
                  <TraceMeta>12s</TraceMeta>
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent className="whitespace-pre-wrap">
                I should run the flaky test on its own before I change anything.
              </TraceCollapsibleContent>
            </TraceCollapsible>
            <TraceCollapsible defaultOpen>
              <TraceCollapsibleTrigger>
                <TraceLine status="error">
                  <TraceIcon>
                    <TerminalIcon />
                  </TraceIcon>
                  <TraceTitle>Ran 2 commands</TraceTitle>
                  <TraceMeta>1 failed</TraceMeta>
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent keepMounted>
                <Trace>
                  <TraceLine>
                    <TraceIcon>
                      <TerminalIcon />
                    </TraceIcon>
                    <TraceTitle>Ran</TraceTitle>
                    <TraceTarget code>{install}</TraceTarget>
                  </TraceLine>
                  <TraceCollapsible>
                    <TraceCollapsibleTrigger>
                      <TraceLine status="error">
                        <TraceIcon>
                          <TerminalIcon />
                        </TraceIcon>
                        <TraceTitle>Failed to run</TraceTitle>
                        <TraceTarget code>{runSpec}</TraceTarget>
                      </TraceLine>
                    </TraceCollapsibleTrigger>
                    <TraceCollapsibleContent>
                      <CodeBlock size="sm" variant="destructive">
                        <CodeBlockContent wrap>
                          {TEST_OUTPUT}
                        </CodeBlockContent>
                      </CodeBlock>
                    </TraceCollapsibleContent>
                  </TraceCollapsible>
                </Trace>
              </TraceCollapsibleContent>
            </TraceCollapsible>
          </Trace>
          <p>The selection test times out after a refresh. Reading the session list.</p>
          <Trace>
            <a href="#turn">
              <TraceLine>
                <TraceIcon>
                  <FileTextIcon />
                </TraceIcon>
                <TraceTitle>Read</TraceTitle>
                <TraceTarget code>{listFile}</TraceTarget>
                <TraceIcon>
                  <ChevronRightIcon />
                </TraceIcon>
              </TraceLine>
            </a>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  )
}
