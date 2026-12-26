import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationScope,
  ConfirmationScopeItem,
  ConfirmationTitle,
} from "@prismshadow/penguin-kit"

export function PatternApprovalBlanket() {
  return (
    <Confirmation className="w-full max-w-md">
      <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>git log --oneline -20</CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationScope defaultValue="once">
        <ConfirmationScopeItem value="once">Only this time</ConfirmationScopeItem>
        <ConfirmationScopeItem value="always">Always allow git</ConfirmationScopeItem>
      </ConfirmationScope>
      <ConfirmationActions>
        <ConfirmationAction decision="deny">Deny</ConfirmationAction>
        <ConfirmationAction decision="allow">Allow</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
