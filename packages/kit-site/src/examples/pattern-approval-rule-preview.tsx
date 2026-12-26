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
  PermissionRuleExample,
  PermissionRuleExamples,
} from "@prismshadow/penguin-kit"

export function PatternApprovalRulePreview() {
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
        <ConfirmationScopeItem
          value="project"
          description={
            <span className="flex flex-col gap-1.5">
              <span>
                Saves <code className="font-mono">Bash(git log *)</code>, which matches:
              </span>
              <PermissionRuleExamples>
                <PermissionRuleExample matched>git log -p src/auth/refresh.ts</PermissionRuleExample>
                <PermissionRuleExample>git push</PermissionRuleExample>
                <PermissionRuleExample>git reset --hard</PermissionRuleExample>
              </PermissionRuleExamples>
            </span>
          }
        >
          Always, in this project
        </ConfirmationScopeItem>
      </ConfirmationScope>
      <ConfirmationActions>
        <ConfirmationAction decision="deny">Deny</ConfirmationAction>
        <ConfirmationAction decision="allow">Allow</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
