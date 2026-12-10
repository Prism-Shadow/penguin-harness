"use client"

import * as React from "react"
import {
  ArrowUpRightIcon,
  BrainIcon,
  CircleCheckIcon,
  CircleXIcon,
  GlobeIcon,
  LoaderCircleIcon,
} from "lucide-react"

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

import { versions } from "../blocks/demo-data"

// The agent asked why CI fails after the Vite bump (bumpViteStory): a scripted turn. Each step takes `ms` to play out; reasoning and text stream over it.
type Step =
  | { type: "reasoning"; text: string; ms: number }
  | { type: "tool"; command: string; ms: number; output?: string; error?: string }
  | { type: "source"; title: string; url: string; ms: number }
  | { type: "sleep"; ms: number }
  | { type: "text"; text: string; ms: number }

type Part =
  | { type: "reasoning"; text: string; done: boolean }
  | { type: "tool"; command: string; state: "running" | "done" | "error"; output: string }
  | { type: "source"; title: string; url: string }
  | { type: "text"; text: string; done: boolean }

const question = "Why does pnpm install fail in CI?"

const script: Step[] = [
  {
    type: "reasoning",
    text: "CI installs with a frozen lockfile, so the install stops when `package.json` and `pnpm-lock.yaml` disagree. I should check what the last commit changed, then reproduce the install.",
    ms: 2000,
  },
  { type: "tool", command: "pnpm --version", ms: 700, output: versions.pnpm },
  {
    type: "tool",
    command: "git diff --stat HEAD~1 -- package.json pnpm-lock.yaml",
    ms: 900,
    output: " package.json | 4 ++--\n 1 file changed, 2 insertions(+), 2 deletions(-)",
  },
  {
    type: "tool",
    command: "pnpm install --frozen-lockfile",
    ms: 1200,
    error:
      'ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile" because pnpm-lock.yaml is not up to date with package.json',
  },
  { type: "source", title: "pnpm install | pnpm.io", url: "https://pnpm.io/cli/install#--frozen-lockfile", ms: 0 },
  { type: "source", title: "Continuous Integration | pnpm.io", url: "https://pnpm.io/continuous-integration", ms: 0 },
  { type: "sleep", ms: 1000 },
  {
    type: "text",
    text: "The Vite bump changed `package.json` without updating `pnpm-lock.yaml`, so the frozen install fails. Run `pnpm install` locally and commit the lockfile.",
    ms: 1600,
  },
]

/** Text with its `code` spans in the code face; a span still streaming in is code already. */
function withCode(text: string) {
  return text.split("`").map((part, i) => (i % 2 ? <code key={i} className="font-mono">{part}</code> : part))
}

const total = script.reduce((sum, step) => sum + step.ms, 0)

/** What the turn looks like `elapsed` ms after it started. */
function partsAt(elapsed: number): Part[] {
  const parts: Part[] = []
  let start = 0
  for (const step of script) {
    if (elapsed < start) break
    const progress = step.ms === 0 ? 1 : Math.min(1, (elapsed - start) / step.ms)
    if (step.type === "reasoning" || step.type === "text") {
      parts.push({
        type: step.type,
        text: step.text.slice(0, Math.ceil(step.text.length * progress)),
        done: progress >= 1,
      })
    } else if (step.type === "tool") {
      const state = progress < 1 ? "running" : step.error ? "error" : "done"
      parts.push({ type: "tool", command: step.command, state, output: step.error ?? step.output ?? "" })
    } else if (step.type === "source") {
      parts.push({ type: "source", title: step.title, url: step.url })
    }
    start += step.ms
  }
  return parts
}

/** Plays the script on a timer. Starts finished, so the page opens on the whole turn. */
function useScriptedTurn() {
  const [elapsed, setElapsed] = React.useState(total)
  const [startedAt, setStartedAt] = React.useState<number | null>(null)

  React.useEffect(() => {
    if (startedAt === null) return
    const interval = setInterval(() => {
      const next = Math.min(total, performance.now() - startedAt)
      setElapsed(next)
      if (next >= total) setStartedAt(null)
    }, 40)
    return () => clearInterval(interval)
  }, [startedAt])

  return {
    parts: partsAt(elapsed),
    playing: startedAt !== null,
    replay: () => {
      setElapsed(0)
      setStartedAt(performance.now())
    },
  }
}

function ThinkingRow({ text, running }: { text: string; running: boolean }) {
  const [open, setOpen] = React.useState<boolean>()

  const line = (
    <TraceLine status={running ? "running" : undefined}>
      <TraceIcon>
        <BrainIcon />
      </TraceIcon>
      <TraceTitle>{running ? "Thinking" : "Thought for 2s"}</TraceTitle>
    </TraceLine>
  )

  if (text.length === 0) return line

  return (
    <TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="whitespace-pre-wrap">{withCode(text)}</TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function ToolRow({
  part,
  defaultOpen,
}: {
  part: Extract<Part, { type: "tool" }>
  defaultOpen?: boolean
}) {
  if (part.state === "running") {
    return (
      <TraceLine status="running">
        <TraceIcon>
          <LoaderCircleIcon className="animate-spin" />
        </TraceIcon>
        <TraceTitle>
          Running <code className="font-mono">{part.command}</code>
        </TraceTitle>
      </TraceLine>
    )
  }

  const failed = part.state === "error"

  return (
    <TraceCollapsible defaultOpen={defaultOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={failed ? "error" : undefined}>
          <TraceIcon>{failed ? <CircleXIcon /> : <CircleCheckIcon />}</TraceIcon>
          <TraceTitle>
            {failed ? "Failed to run" : "Ran"}{" "}
            <code className="font-mono">{part.command}</code>
          </TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
          <CodeBlockContent wrap className="max-h-64">
            {part.output}
          </CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function SourcesRow({
  sources,
  running,
}: {
  sources: Extract<Part, { type: "source" }>[]
  running: boolean
}) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? "running" : undefined}>
          <TraceIcon>
            {running ? <LoaderCircleIcon className="animate-spin" /> : <GlobeIcon />}
          </TraceIcon>
          <TraceTitle>
            {running ? "Using" : "Used"} {sources.length} sources
          </TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          {sources.map((source) => (
            <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
              <TraceLine>
                <TraceIcon>
                  <GlobeIcon />
                </TraceIcon>
                <TraceTitle>
                  {source.title}
                  <span className="sr-only"> (opens in a new tab)</span>
                </TraceTitle>
                <TraceIcon>
                  <ArrowUpRightIcon />
                </TraceIcon>
              </TraceLine>
            </a>
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

export function TraceDemo() {
  const { parts, playing, replay } = useScriptedTurn()
  const sources = parts.filter((part) => part.type === "source")
  const text = parts.find((part) => part.type === "text")?.text ?? ""
  let toolIndex = 0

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
        <MessageContent className="gap-4" aria-busy={playing}>
          {parts.length > 0 && (
            <Trace>
              {parts.map((part, index) => {
                if (part.type === "reasoning") {
                  return <ThinkingRow key={index} text={part.text} running={!part.done} />
                }
                if (part.type === "tool") {
                  toolIndex += 1
                  return <ToolRow key={index} part={part} defaultOpen={toolIndex === 3} />
                }
                return null
              })}
              {sources.length > 0 && (
                <SourcesRow sources={sources} running={playing && text.length === 0} />
              )}
            </Trace>
          )}
          {text && <p>{withCode(text)}</p>}
        </MessageContent>
      </Message>
      {!playing && (
        <Button variant="outline" size="sm" className="mt-auto self-start rounded-full px-3 text-sm" onClick={replay}>
          Replay
        </Button>
      )}
    </div>
  )
}
