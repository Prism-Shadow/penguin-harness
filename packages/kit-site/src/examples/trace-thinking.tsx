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

const question = "Why is the checkout deploy so slow?"

const reasoning =
  "The build log shows install and compile finish in under a minute. Image optimization takes almost four, and it reruns on every deploy because the cache key includes the commit hash."

const answer =
  "Image optimization is the bottleneck. Key its cache on the lockfile and the image directory instead of the commit hash."

// Timeline of the simulated turn, in ms.
const THINK_MS = 3600
const PAUSE_MS = 400
const ANSWER_MS = 1400
const TOTAL_MS = THINK_MS + PAUSE_MS + ANSWER_MS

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
  const slice = (text: string, from: number, ms: number) =>
    text.slice(0, Math.ceil(text.length * Math.max(0, Math.min(1, (t - from) / ms))))

  return {
    sent: elapsed !== null,
    playing: startedAt !== null,
    thinking: t < THINK_MS,
    reasoning: slice(reasoning, 0, THINK_MS),
    answer: slice(answer, THINK_MS + PAUSE_MS, ANSWER_MS),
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
              <Trace>
                <ThinkingTrace text={turn.reasoning} running={turn.playing && turn.thinking} />
              </Trace>
              {turn.answer && <p>{turn.answer}</p>}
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
