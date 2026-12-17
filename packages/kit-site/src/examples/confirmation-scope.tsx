"use client"

import * as React from "react"

import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRejected,
  ConfirmationRequest,
  ConfirmationScope,
  ConfirmationScopeItem,
  ConfirmationTitle,
  type ToolState,
  usePresence,
} from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

const rule = `Bash(${testRun.command} *)`

const outcomes: Record<string, string> = {
  once: `Allowed once. ${testRun.passed} tests passed.`,
  session: `Allowed for this session. ${testRun.passed} tests passed.`,
  project: `Allowed in this project: ${rule}. ${testRun.passed} tests passed.`,
}

export function ConfirmationScopeDemo() {
  const [state, setState] = React.useState<ToolState>("approval-requested")
  const [scope, setScope] = React.useState("once")
  // "Ask again" fades in after the answer and out once the card asks again.
  const again = React.useRef<HTMLButtonElement>(null)
  const askAgain = usePresence(again, state !== "approval-requested")

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Confirmation
        state={state}
        approval={{ approved: state === "output-denied" ? false : undefined }}
      >
        <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
        <ConfirmationRequest>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{testRun.command}</CodeBlockContent>
          </CodeBlock>
        </ConfirmationRequest>
        <ConfirmationScope value={scope} onValueChange={(value) => setScope(value as string)}>
          <ConfirmationScopeItem value="once">Only this time</ConfirmationScopeItem>
          <ConfirmationScopeItem value="session">For this session</ConfirmationScopeItem>
          <ConfirmationScopeItem
            value="project"
            description={
              <>
                Saves <code>{rule}</code> to the project rules
              </>
            }
          >
            Always, in this project
          </ConfirmationScopeItem>
        </ConfirmationScope>
        <ConfirmationAccepted>{outcomes[scope]}</ConfirmationAccepted>
        <ConfirmationRejected>Denied. The command did not run.</ConfirmationRejected>
        <ConfirmationActions>
          <ConfirmationAction decision="deny" onClick={() => setState("output-denied")}>
            Deny
          </ConfirmationAction>
          <ConfirmationAction decision="allow" onClick={() => setState("output-available")}>
            Allow
          </ConfirmationAction>
        </ConfirmationActions>
      </Confirmation>
      {askAgain && (
        <button
          ref={again}
          type="button"
          className="text-muted-foreground self-start text-xs underline-offset-4 hover:underline"
          onClick={() => {
            setState("approval-requested")
            setScope("once")
          }}
        >
          Ask again
        </button>
      )}
    </div>
  )
}
