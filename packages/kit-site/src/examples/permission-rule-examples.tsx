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
        <PermissionRulePattern>Bash(pnpm test *)</PermissionRulePattern>
        <PermissionRuleExamples>
          <PermissionRuleExample matched>pnpm test -- src/auth</PermissionRuleExample>
          <PermissionRuleExample matched>pnpm test -- --watch=false</PermissionRuleExample>
          <PermissionRuleExample>pnpm test &amp;&amp; git push</PermissionRuleExample>
          <PermissionRuleExample>pnpm testing</PermissionRuleExample>
        </PermissionRuleExamples>
      </PermissionRule>
    </PermissionRuleList>
  )
}
