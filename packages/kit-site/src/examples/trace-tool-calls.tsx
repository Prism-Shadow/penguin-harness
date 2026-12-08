"use client"

import * as React from "react"
import { TerminalIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
  CodeBlock,
  CodeBlockContent,
  Message,
  MessageContent,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

type ToolCall = {
  command: string
  ms: number
  output?: string
  error?: string
}

const question = "Which package managers are installed on build-01?"

const calls: ToolCall[] = [
  { command: "node --version", ms: 900, output: "v24.18.0" },
  { command: "npm --version", ms: 900, output: "11.6.2" },
  { command: "pnpm --version", ms: 900, error: "command not found: pnpm" },
]

const answer = "Node 24 and npm 11 are installed. pnpm is not."
const ANSWER_MS = 900
const TOTAL_MS = calls.reduce((sum, call) => sum + call.ms, 0) + ANSWER_MS

type ToolState = "running" | "done" | "error"

function useSimulatedTurn() {
  const [elapsed, setElapsed] = React.useState<number | null>(null)
  const [startedAt, setStartedAt] = React.useState<number | null>(null)

  React.useEffect(() => {
    if (startedAt === null) return
    const interval = setInterval(() => {
      const next = Math.min(TOTAL_MS, performance.now() - startedAt)
      setElapsed(next)
      if (next >= TOTAL_MS) setStartedAt(null)
    }, 40)
    return () => clearInterval(interval)
  }, [startedAt])

  const t = elapsed ?? 0
  const tools: { call: ToolCall; state: ToolState }[] = []
  let start = 0
  for (const call of calls) {
    if (t < start) break
    const state: ToolState = t < start + call.ms ? "running" : call.error ? "error" : "done"
    tools.push({ call, state })
    start += call.ms
  }
  const progress = Math.max(0, Math.min(1, (t - start) / ANSWER_MS))
  const text = tools.length === calls.length ? answer.slice(0, Math.ceil(answer.length * progress)) : ""

  return {
    sent: elapsed !== null,
    playing: startedAt !== null,
    tools,
    text,
    send: () => {
      setElapsed(0)
      setStartedAt(performance.now())
    },
    reset: () => {
      setElapsed(null)
      setStartedAt(null)
    },
  }
}

function ToolTrace({ call, state }: { call: ToolCall; state: ToolState }) {
  if (state === "running") {
    return (
      <TraceLine status="running">
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Running {call.command}</TraceTitle>
      </TraceLine>
    )
  }

  const failed = state === "error"

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={failed ? "error" : undefined}>
          <TraceIcon>
            <TerminalIcon />
          </TraceIcon>
          <TraceTitle>
            {failed ? "Failed to run" : "Ran"} {call.command}
          </TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-64">
            {failed ? call.error : call.output}
          </CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

export function TraceToolCalls() {
  const turn = useSimulatedTurn()

  return (
    <div className="flex min-h-72 w-full max-w-sm flex-col gap-4 py-6 text-sm">
      {turn.sent && (
        <>
          <Message align="end">
            <MessageContent>
              <Bubble align="end" variant="muted">
                <BubbleContent>{question}</BubbleContent>
              </Bubble>
            </MessageContent>
          </Message>
          <Message>
            <MessageContent className="gap-4" aria-busy={turn.playing}>
              {turn.tools.length > 0 && (
                <Trace>
                  {turn.tools.map(({ call, state }) => (
                    <ToolTrace key={call.command} call={call} state={state} />
                  ))}
                </Trace>
              )}
              {turn.text && <p>{turn.text}</p>}
            </MessageContent>
          </Message>
        </>
      )}
      {!turn.playing && (
        <Button
          variant="outline"
          size="sm"
          className="mt-auto self-start"
          onClick={turn.sent ? turn.reset : turn.send}
        >
          {turn.sent ? "Reset" : "Send message"}
        </Button>
      )}
    </div>
  )
}
