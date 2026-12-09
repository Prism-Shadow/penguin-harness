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

export function ConfirmationDemo() {
  const [state, setState] = React.useState<ToolState>("approval-requested")
  const [approved, setApproved] = React.useState<boolean | undefined>(undefined)

  return (
    <Confirmation state={state} approval={{ approved }} className="w-full max-w-md">
      <ConfirmationTitle>
        This session wants to push to <code>origin/main</code>. Allow it?
      </ConfirmationTitle>
      <ConfirmationDescription>
        The project asks before any push, whatever the session's approval mode.
      </ConfirmationDescription>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>git push origin main</CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationAccepted>
        Allowed. <code>origin/main</code> has 3 new commits.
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
