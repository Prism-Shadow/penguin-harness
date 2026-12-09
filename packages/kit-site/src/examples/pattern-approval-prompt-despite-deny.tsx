import {
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationDescription,
  ConfirmationRequest,
  ConfirmationTitle,
} from "@prismshadow/penguin-kit"

export function PatternApprovalPromptDespiteDeny() {
  return (
    <Confirmation className="w-full max-w-md">
      <ConfirmationTitle>Allow the agent to run this command?</ConfirmationTitle>
      <ConfirmationDescription>Bash(git push *) allows it, but Bash(git push --force *) denies it.</ConfirmationDescription>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>git push --force origin main</CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationActions>
        <ConfirmationAction decision="deny">Deny</ConfirmationAction>
        <ConfirmationAction decision="allow">Allow once</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
