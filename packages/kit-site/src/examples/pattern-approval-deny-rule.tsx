
import {
  PermissionRule,
  PermissionRuleEffect,
  PermissionRuleList,
  PermissionRulePattern,
  Tool,
  ToolHeader,
  ToolTarget,
  ToolTitle,
} from "@prismshadow/penguin-kit"

export function PatternApprovalDenyRule() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <PermissionRuleList>
        <PermissionRule effect="deny">
          <PermissionRuleEffect />
          <PermissionRulePattern>Bash(git push --force *)</PermissionRulePattern>
        </PermissionRule>
        <PermissionRule effect="allow">
          <PermissionRuleEffect />
          <PermissionRulePattern>Bash(git push *)</PermissionRulePattern>
        </PermissionRule>
      </PermissionRuleList>
      {/* The blocked call: the verb and the command, nothing to open. */}
      <Tool state="output-denied">
        <ToolHeader>
          <ToolTitle className="max-sm:sr-only">Run</ToolTitle>
          <ToolTarget code>git push --force origin main</ToolTarget>
        </ToolHeader>
      </Tool>
      <p className="text-muted-foreground pl-6 text-sm break-keep text-pretty">
        <span>
          Blocked by <code className="font-mono">Bash(git push --force *)</code>. You weren’t asked.
        </span>
      </p>
    </div>
  )
}
