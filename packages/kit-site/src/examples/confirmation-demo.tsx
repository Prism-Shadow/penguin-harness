"use client"

import * as React from "react"

import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationDescription,
  ConfirmationRejected,
  ConfirmationRequest,
  ConfirmationTitle,
  type ToolState,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The one session waiting for approval, and the push it asks for.
const { command } = sessions.fixFlaky.waitingFor!

export function ConfirmationDemo() {
  const [state, setState] = React.useState<ToolState>("approval-requested")
  const [approved, setApproved] = React.useState<boolean | undefined>(undefined)

  return (
    <Confirmation state={state} approval={{ approved }} className="w-full max-w-md">
      {/* An inline, unbroken chip lets the browser keep 「。」 with it, so the zh line never opens on it. */}
      <ConfirmationTitle className="[&_code]:inline [&_code]:whitespace-nowrap">
        This session wants to push to <code>fix/session-list</code>. Allow it?
      </ConfirmationTitle>
      <ConfirmationDescription>
        The project asks before any push, whatever the session’s approval mode.
      </ConfirmationDescription>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>{command}</CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationAccepted>
        Allowed. The fix is on <code>fix/session-list</code>. Nothing is merged.
      </ConfirmationAccepted>
      <ConfirmationRejected>Denied. Nothing was pushed.</ConfirmationRejected>
      <ConfirmationActions>
        <ConfirmationAction
          decision="deny"
          onClick={() => {
            setApproved(false)
            setState("output-denied")
          }}
        >
          Deny
        </ConfirmationAction>
        <ConfirmationAction
          decision="allow"
          onClick={() =>
            new Promise<void>((resolve) =>
              window.setTimeout(() => {
                setApproved(true)
                setState("output-available")
                resolve()
              }, 800)
            )
          }
        >
          Allow once
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
