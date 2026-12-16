"use client"

import * as React from "react"

import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationQueue,
  ConfirmationQueueNext,
  ConfirmationRejected,
  ConfirmationRequest,
  ConfirmationTitle,
  type ToolState,
  usePresence,
} from "@prismshadow/penguin-kit"

import { sessions, testRun } from "../blocks/demo-data"

// What the waiting session runs before its push: the suite, then the push it asks for.
const calls = [
  { id: "lint", command: "pnpm lint" },
  { id: "test", command: testRun.command },
  { id: "push", command: sessions.fixFlaky.waitingFor!.command },
]

export function ConfirmationQueueDemo() {
  const [states, setStates] = React.useState<Record<string, ToolState>>({})
  const decide = (id: string, state: ToolState) => setStates((s) => ({ ...s, [id]: state }))
  // "Ask again" fades in after the first answer and out once the queue is back to its start.
  const again = React.useRef<HTMLButtonElement>(null)
  const askAgain = usePresence(again, Object.keys(states).length > 0)

  return (
    <ConfirmationQueue className="flex w-full max-w-md flex-col gap-3">
      {calls.map((call) => {
        const state = states[call.id] ?? "approval-requested"
        return (
          <Confirmation key={call.id} state={state}>
            <ConfirmationTitle>Run this command?</ConfirmationTitle>
            <ConfirmationRequest>
              <CodeBlock size="sm">
                <CodeBlockContent wrap>{call.command}</CodeBlockContent>
              </CodeBlock>
            </ConfirmationRequest>
            <ConfirmationAccepted>Allowed {call.command}</ConfirmationAccepted>
            <ConfirmationRejected>Denied {call.command}</ConfirmationRejected>
            <ConfirmationActions>
              <ConfirmationAction decision="deny" onClick={() => decide(call.id, "output-denied")}>
                Deny
              </ConfirmationAction>
              <ConfirmationAction decision="allow" onClick={() => decide(call.id, "output-available")}>
                Allow once
              </ConfirmationAction>
            </ConfirmationActions>
          </Confirmation>
        )
      })}
      <div className="flex justify-end">
        <ConfirmationQueueNext />
      </div>
      {askAgain && (
        <button
          ref={again}
          type="button"
          className="text-muted-foreground self-start text-xs underline-offset-4 hover:underline"
          onClick={() => setStates({})}
        >
          Ask again
        </button>
      )}
    </ConfirmationQueue>
  )
}
