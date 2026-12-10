// The page scripts/render-sample-video.mjs records into public/videos/sample.mp4: the flaky-e2e
// session (sessions.fixFlaky) from its failing test to the push it waits on, built from kit parts.
import "../../src/app.css"

import * as React from "react"
import { createRoot } from "react-dom/client"
import { BrainIcon, FilePenIcon, GitCommitHorizontalIcon, TerminalIcon } from "lucide-react"

import {
  Badge,
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import {
  fixFlakyCommit,
  fixFlakyCommitTitle,
  fixFlakyFailure,
  fixFlakyThoughtSeconds,
  fixFlakyTurn,
  machineName,
  machines,
  models,
  sessions,
} from "../../src/blocks/demo-data"

const session = sessions.fixFlaky
const files = session.files!
const command = session.waitingFor!.command
const branch = command.split(" ").pop()!
const fileName = (p: string) => p.split("/").pop()

/** How long each step stays before the next appears, in ms. The last step holds to the end. */
const STEP_MS = 1600

function Step({ show, children }: { show: boolean; children: React.ReactNode }) {
  return (
    <div
      className="flex flex-col gap-1 transition-[opacity,translate] duration-300 ease-out"
      style={{ opacity: show ? 1 : 0, translate: show ? "0 0" : "0 6px" }}
    >
      {children}
    </div>
  )
}

function Replay() {
  const [step, setStep] = React.useState(0)
  React.useEffect(() => {
    ;(window as unknown as { __ready: boolean }).__ready = true
    const id = window.setInterval(() => setStep((s) => s + 1), STEP_MS)
    return () => window.clearInterval(id)
  }, [])
  React.useEffect(() => {
    if (step >= 4) (window as unknown as { __done: boolean }).__done = true
  }, [step])

  return (
    <div className="bg-background text-foreground flex h-[360px] w-[640px] flex-col gap-3 overflow-hidden px-8 py-4 text-sm">
      <header className="flex items-center gap-2">
        <span className="font-medium">{session.title.en}</span>
        <Badge variant="secondary" className="font-mono">{branch}</Badge>
        <span className="text-muted-foreground ml-auto text-xs">
          {models[session.model].name} · {machineName(machines[session.machine], "en")}
        </span>
      </header>
      <Trace className="gap-1.5">
        <Step show>
          <TraceLine status="error">
            <TraceIcon>
              <TerminalIcon />
            </TraceIcon>
            <TraceTitle>
              Failed to run <code className="font-mono">{fixFlakyTurn.commands[1]}</code>
            </TraceTitle>
          </TraceLine>
          <TraceDescription className="pl-6 font-mono text-xs">
            ✕ {fixFlakyFailure.test}: timed out after {fixFlakyFailure.timeoutMs} ms
          </TraceDescription>
        </Step>
        <Step show={step >= 1}>
          <TraceLine>
            <TraceIcon>
              <BrainIcon />
            </TraceIcon>
            <TraceTitle>Thought for {fixFlakyThoughtSeconds}s</TraceTitle>
          </TraceLine>
        </Step>
        <Step show={step >= 2}>
          <TraceLine>
            <TraceIcon>
              <FilePenIcon />
            </TraceIcon>
            <TraceTitle>Edited {files.length} files</TraceTitle>
          </TraceLine>
          <TraceDescription className="flex flex-wrap gap-x-4 pl-6 font-mono text-xs">
            {files.map((f) => (
              <span key={f.path}>
                {fileName(f.path)} <span className="text-emerald-500">+{f.added}</span>{" "}
                <span className="text-red-500">−{f.removed}</span>
              </span>
            ))}
          </TraceDescription>
        </Step>
        <Step show={step >= 3}>
          <TraceLine>
            <TraceIcon>
              <GitCommitHorizontalIcon />
            </TraceIcon>
            <TraceTitle>
              Committed <code className="font-mono">{fixFlakyCommit.hash}</code> {fixFlakyCommitTitle}
            </TraceTitle>
          </TraceLine>
        </Step>
      </Trace>
      <Step show={step >= 4}>
        <Confirmation state="approval-requested" approval={{}}>
          <ConfirmationTitle>
            This session wants to push to <code className="font-mono">{branch}</code>. Allow it?
          </ConfirmationTitle>
          <ConfirmationRequest>
            <CodeBlock size="sm">
              <CodeBlockContent wrap>{command}</CodeBlockContent>
            </CodeBlock>
          </ConfirmationRequest>
          <ConfirmationActions>
            <ConfirmationAction decision="deny">Deny</ConfirmationAction>
            <ConfirmationAction decision="allow">Allow once</ConfirmationAction>
          </ConfirmationActions>
        </Confirmation>
      </Step>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<Replay />)
