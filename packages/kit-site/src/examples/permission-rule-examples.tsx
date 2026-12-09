import {
  PermissionRule,
  PermissionRuleEffect,
  PermissionRuleExample,
  PermissionRuleExamples,
  PermissionRuleList,
  PermissionRulePattern,
} from "@prismshadow/penguin-kit"

export function PermissionRuleExamplesDemo() {
  return (
    <PermissionRuleList className="w-full max-w-md">
      <PermissionRule effect="allow">
        <PermissionRuleEffect />
        <PermissionRulePattern>Bash(npm test *)</PermissionRulePattern>
        <PermissionRuleExamples>
          <PermissionRuleExample matched>npm test -- src/auth</PermissionRuleExample>
          <PermissionRuleExample matched>npm test -- --watch=false</PermissionRuleExample>
          <PermissionRuleExample>npm test &amp;&amp; git push</PermissionRuleExample>
          <PermissionRuleExample>npm testing</PermissionRuleExample>
        </PermissionRuleExamples>
      </PermissionRule>
    </PermissionRuleList>
  )
}
