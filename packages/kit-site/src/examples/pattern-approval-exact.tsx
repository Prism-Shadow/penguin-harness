import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
} from "@prismshadow/penguin-kit"

export function PatternApprovalExact() {
  return (
    <Confirmation className="w-full max-w-md">
      <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>rm -rf node_modules dist &amp;&amp; pnpm install</CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationActions>
        <ConfirmationAction decision="deny">Deny</ConfirmationAction>
        <ConfirmationAction decision="allow">Allow once</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
