"use client"

import * as React from "react"
import { BrainIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  Button,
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

const question = "Why does the trace view lag on a long session?"

const reasoning =
  "The trace view renders every row of the session at once. Each new line that streams in changes the list, so every row renders again, and a long session has thousands of them."

const answer =
  "Every row renders again when a line streams in. Memoize the rows and virtualize the list, so only the rows on screen render."

// Timeline of the simulated turn, in ms.
const THINK_MS = 3600
const PAUSE_MS = 400
const ANSWER_MS = 1400
const TOTAL_MS = THINK_MS + PAUSE_MS + ANSWER_MS

function useSimulatedTurn() {
  // The turn starts finished, so the stage shows it at rest; Replay plays it again.
  const [elapsed, setElapsed] = React.useState(TOTAL_MS)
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

  const t = elapsed
  const slice = (text: string, from: number, ms: number) =>
    text.slice(0, Math.ceil(text.length * Math.max(0, Math.min(1, (t - from) / ms))))

  return {
    playing: startedAt !== null,
    thinking: t < THINK_MS,
    reasoning: slice(reasoning, 0, THINK_MS),
    answer: slice(answer, THINK_MS + PAUSE_MS, ANSWER_MS),
    send: () => {
      setElapsed(0)
      setStartedAt(performance.now())
    },
  }
}

function ThinkingTrace({ text, running }: { text: string; running: boolean }) {
  const [open, setOpen] = React.useState<boolean>()

  const line = (
    <TraceLine status={running ? "running" : undefined}>
      <TraceIcon>
        <BrainIcon />
      </TraceIcon>
      <TraceTitle>{running ? "Thinking" : "Thought"}</TraceTitle>
    </TraceLine>
  )

  // Until the first reasoning text arrives there is nothing to expand.
  if (text.length === 0) return line

  return (
    <TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="whitespace-pre-wrap">{text}</TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

export function TraceThinking() {
  const turn = useSimulatedTurn()

  return (
    <div className="flex min-h-72 w-full max-w-sm flex-col gap-4 py-6 text-sm">
      <Message align="end">
        <MessageContent>
          <Bubble align="end" variant="muted">
            <BubbleContent>{question}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent className="gap-4" aria-busy={turn.playing}>
          <Trace>
            <ThinkingTrace text={turn.reasoning} running={turn.playing && turn.thinking} />
          </Trace>
          {turn.answer && <p>{turn.answer}</p>}
        </MessageContent>
      </Message>
      {!turn.playing && (
        <Button
          variant="outline"
          size="sm"
          className="mt-auto self-start rounded-full px-3 text-sm"
          onClick={turn.send}
        >
          Replay
        </Button>
      )}
    </div>
  )
}
