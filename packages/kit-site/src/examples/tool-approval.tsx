"use client"

import * as React from "react"

import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAccepted,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationCaption,
  ConfirmationRejected,
  ConfirmationRequest,
  ConfirmationTitle,
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
  type ToolState,
  ToolTarget,
  ToolTitle,
} from "@prismshadow/penguin-kit"

const command = "git push origin fix/session-list"

export function ToolApproval() {
  const [state, setState] = React.useState<ToolState>("approval-requested")
  const [approved, setApproved] = React.useState<boolean | undefined>(undefined)

  function decide(allow: boolean) {
    setApproved(allow)
    if (!allow) {
      setState("output-denied")
      return
    }
    setState("approval-responded")
    return new Promise<void>((resolve) =>
      window.setTimeout(() => {
        setState("output-available")
        resolve()
      }, 1500)
    )
  }

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Tool state={state}>
        <ToolHeader>
          <ToolTitle>Run</ToolTitle>
          <ToolTarget code>{command}</ToolTarget>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command }} />
          {state === "output-available" && <ToolOutput output=" * [new branch]      fix/session-list -> fix/session-list" />}
        </ToolContent>
      </Tool>
      <Confirmation state={state} approval={{ approved }}>
        <ConfirmationCaption>Run command</ConfirmationCaption>
        <ConfirmationTitle>Push the fix branch to origin</ConfirmationTitle>
        <ConfirmationRequest>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{command}</CodeBlockContent>
          </CodeBlock>
        </ConfirmationRequest>
        <ConfirmationAccepted>You allowed this command</ConfirmationAccepted>
        <ConfirmationRejected>You denied this command</ConfirmationRejected>
        <ConfirmationActions>
          <ConfirmationAction decision="deny" onClick={() => decide(false)}>
            Deny
          </ConfirmationAction>
          <ConfirmationAction decision="allow" onClick={() => decide(true)}>
            Allow once
          </ConfirmationAction>
        </ConfirmationActions>
      </Confirmation>
      {state !== "approval-requested" && (
        <button
          type="button"
          className="text-muted-foreground self-start text-xs underline-offset-4 hover:underline"
          onClick={() => {
            setState("approval-requested")
            setApproved(undefined)
          }}
        >
          Reset
        </button>
      )}
    </div>
  )
}
