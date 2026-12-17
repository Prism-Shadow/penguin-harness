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
  ElapsedTime,
  PermissionRuleExample,
  PermissionRuleExamples,
  Tool,
  ToolHeader,
  ToolMeta,
  ToolTarget,
  ToolTitle,
  type ToolState,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run asks to run its tests; the project rule covers pnpm test and nothing longer.
const { testCommand: command, testRule: rule } = tokenRefresh

export function PatternApprovalFlow() {
  const [state, setState] = React.useState<ToolState>("approval-requested")
  const [scope, setScope] = React.useState("once")

  const outcome =
    scope === "session"
      ? "Allowed for this session"
      : scope === "project"
        ? `Allowed in this project, and saved ${rule}`
        : "Allowed only this time"

  function allow() {
    setState("approval-responded")
    return new Promise<void>((resolve) =>
      window.setTimeout(() => {
        setState("output-available")
        resolve()
      }, 1200)
    )
  }

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      {/* The call's line: the verb, the command in the code face, and once it ran, how long it took. */}
      <Tool state={state}>
        <ToolHeader>
          <ToolTitle className="max-sm:sr-only">{state === "output-available" ? "Ran" : "Run"}</ToolTitle>
          <ToolTarget code>{command}</ToolTarget>
          {state === "output-available" ? (
            <ToolMeta>
              <ElapsedTime offset={2400} running={false} />
            </ToolMeta>
          ) : null}
        </ToolHeader>
      </Tool>
      <Confirmation state={state} approval={{ approved: state === "output-denied" ? false : undefined }}>
        <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
        <ConfirmationRequest>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{command}</CodeBlockContent>
          </CodeBlock>
        </ConfirmationRequest>
        <ConfirmationScope value={scope} onValueChange={(value) => setScope(value as string)}>
          <ConfirmationScopeItem value="once">Only this time</ConfirmationScopeItem>
          <ConfirmationScopeItem value="session">For this session</ConfirmationScopeItem>
          <ConfirmationScopeItem
            value="project"
            description={
              <span className="flex flex-col gap-1.5">
                <span>
                  Saves <code className="font-mono">{rule}</code>, which matches:
                </span>
                <PermissionRuleExamples>
                  <PermissionRuleExample matched>{command}</PermissionRuleExample>
                  <PermissionRuleExample matched>pnpm test</PermissionRuleExample>
                  <PermissionRuleExample>pnpm testing</PermissionRuleExample>
                </PermissionRuleExamples>
              </span>
            }
          >
            Always, in this project
          </ConfirmationScopeItem>
        </ConfirmationScope>
        <ConfirmationAccepted>{outcome}</ConfirmationAccepted>
        <ConfirmationRejected>Denied. The agent was told not to run it.</ConfirmationRejected>
        <ConfirmationActions>
          <ConfirmationAction decision="deny" onClick={() => setState("output-denied")}>
            Deny
          </ConfirmationAction>
          <ConfirmationAction decision="allow" onClick={allow}>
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
