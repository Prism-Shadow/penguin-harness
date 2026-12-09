import { CircleSlashIcon } from "lucide-react"

import {
  PermissionRule,
  PermissionRuleEffect,
  PermissionRuleList,
  PermissionRulePattern,
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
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
      <Tool state="output-denied">
        <ToolHeader>
          <ToolTitle>
            Run <code className="font-mono">git push --force origin main</code>
          </ToolTitle>
        </ToolHeader>
        <ToolContent>
          <ToolInput input={{ command: "git push --force origin main" }} />
        </ToolContent>
      </Tool>
      <p className="text-muted-foreground flex items-center gap-2 text-sm">
        <CircleSlashIcon aria-hidden="true" className="size-4 shrink-0" />
        <span>
          Blocked by <code className="font-mono">Bash(git push --force *)</code>. You weren’t asked.
        </span>
      </p>
    </div>
  )
}
