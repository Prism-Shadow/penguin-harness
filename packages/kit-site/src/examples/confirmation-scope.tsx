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
} from "@prismshadow/penguin-kit"

const outcomes: Record<string, string> = {
  once: "Allowed once. 42 tests passed.",
  session: "Allowed for this session. 42 tests passed.",
  project: "Allowed in this project: Bash(npm test *). 42 tests passed.",
}

export function ConfirmationScopeDemo() {
  const [state, setState] = React.useState<ToolState>("approval-requested")
  const [scope, setScope] = React.useState("once")

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Confirmation
        state={state}
        approval={{ approved: state === "output-denied" ? false : undefined }}
      >
        <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
        <ConfirmationRequest>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>npm test -- --watch=false</CodeBlockContent>
          </CodeBlock>
        </ConfirmationRequest>
        <ConfirmationScope value={scope} onValueChange={(value) => setScope(value as string)}>
          <ConfirmationScopeItem value="once">Only this time</ConfirmationScopeItem>
          <ConfirmationScopeItem value="session">For this session</ConfirmationScopeItem>
          <ConfirmationScopeItem
            value="project"
            description={
              <>
                Saves <code>Bash(npm test *)</code> to the project rules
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
      {state !== "approval-requested" && (
        <button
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
