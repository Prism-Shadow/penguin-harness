"use client"

import * as React from "react"

import {
  Bubble,
  BubbleContent,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Tool,
  ToolContent,
  ToolHeader,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceMeta,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { fixFlakyFailure, fixFlakyTurn, sessions } from "../blocks/demo-data"

// The flaky-e2e session's first turn (fixFlakyTurn), with the long output of its failing spec.
const listSpec = sessions.fixFlaky.files![1].path
const listFile = sessions.fixFlaky.files![0].path
const [install, runSpec] = fixFlakyTurn.commands

const INSTALL_OUTPUT = Array.from({ length: 18 }, (_, i) => `Progress: resolved ${(i + 1) * 64}, reused ${(i + 1) * 61}, downloaded ${i * 3}`)
  .concat("Done in 8.4s")
  .join("\n")

const TEST_OUTPUT = `FAIL  ${listSpec}
  ✕ ${fixFlakyFailure.test}

Exceeded timeout of ${fixFlakyFailure.timeoutMs} ms for a test.
${Array.from({ length: 14 }, (_, i) => `    at step ${i + 1} (${listSpec}:${fixFlakyFailure.line + i}:7)`).join("\n")}`

export function MessageScrollerSticky() {
  return (
    <Card className="mx-auto h-112 w-full max-w-md gap-0 overflow-hidden [--card-spacing:--spacing(5)]">
      <CardHeader className="border-b">
        <CardTitle>Fix the flaky test</CardTitle>
      </CardHeader>
      <MessageScrollerProvider defaultScrollPosition="start">
        <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
          {/* The card is the surface under the stuck head, so the head takes the card's fill. */}
          <MessageScroller style={{ "--trace-sticky-background": "var(--card)" } as React.CSSProperties}>
            <MessageScrollerViewport aria-label="Messages, sticky head example">
              <MessageScrollerContent className="gap-4 p-(--card-spacing)">
                <MessageScrollerItem>
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent>Why does the selection test fail after a refresh?</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <TraceCollapsible variant="group" defaultOpen>
                    <TraceCollapsibleTrigger>
                      <TraceLine>
                        <TraceTitle>Worked for 2m 4s</TraceTitle>
                        <TraceMeta>1 command failed</TraceMeta>
                      </TraceLine>
                    </TraceCollapsibleTrigger>
                    <TraceCollapsibleContent>
                      <Trace>
                        <Reasoning duration={12}>
                          <ReasoningTrigger />
                          <ReasoningContent>
                            I should run the flaky test on its own before I change anything.
                          </ReasoningContent>
                        </Reasoning>
                        <Tool defaultOpen>
                          <ToolHeader>
                            <ToolTitle>Ran</ToolTitle>
                            <ToolTarget code>{install}</ToolTarget>
                            <ToolMeta>8.4s</ToolMeta>
                          </ToolHeader>
                          <ToolContent>
                            <ToolOutput>
                              <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap">{INSTALL_OUTPUT}</pre>
                            </ToolOutput>
                          </ToolContent>
                        </Tool>
                        <Tool state="output-error" defaultOpen>
                          <ToolHeader>
                            <ToolTitle>Failed to run</ToolTitle>
                            <ToolTarget code>{runSpec}</ToolTarget>
                            <ToolMeta>1m 41s</ToolMeta>
                          </ToolHeader>
                          <ToolContent>
                            <ToolOutput>
                              <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap">{TEST_OUTPUT}</pre>
                            </ToolOutput>
                          </ToolContent>
                        </Tool>
                        <Tool>
                          <ToolHeader>
                            <ToolTitle>Read</ToolTitle>
                            <ToolTarget code>{listFile}</ToolTarget>
                            <ToolMeta>0.4s</ToolMeta>
                          </ToolHeader>
                        </Tool>
                      </Trace>
                    </TraceCollapsibleContent>
                  </TraceCollapsible>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <Message>
                    <MessageContent>
                      <p className="text-sm">
                        The selection test times out after a refresh: the list renders before its sessions
                        have loaded. I will wait for the list before checking the selection.
                      </p>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </CardContent>
      </MessageScrollerProvider>
    </Card>
  )
}
