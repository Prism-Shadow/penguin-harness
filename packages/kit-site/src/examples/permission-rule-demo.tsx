"use client"

import * as React from "react"
import { Trash2Icon } from "lucide-react"

import {
  Button,
  PermissionRule,
  PermissionRuleActions,
  PermissionRuleEffect,
  PermissionRuleList,
  PermissionRuleMeta,
  PermissionRulePattern,
  toast,
  type PermissionEffect,
} from "@prismshadow/penguin-kit"

type Rule = { id: string; effect: PermissionEffect; pattern: string; meta: string }

const initial: Rule[] = [
  { id: "1", effect: "deny", pattern: "Bash(git push --force *)", meta: "Project · added by you" },
  { id: "2", effect: "ask", pattern: "Bash(npm publish *)", meta: "Project · from .penguin/settings.json" },
  { id: "3", effect: "allow", pattern: "Bash(npm test *)", meta: "Project · added today" },
  { id: "4", effect: "allow", pattern: "WebFetch(domain:github.com)", meta: "All projects · added 3 days ago" },
]

export function PermissionRuleDemo() {
  const [rules, setRules] = React.useState(initial)

  function remove(rule: Rule) {
    const index = rules.indexOf(rule)
    setRules((list) => list.filter((r) => r.id !== rule.id))
    toast(`Removed ${rule.pattern}`, {
      action: {
        label: "Undo",
        onClick: () =>
          setRules((list) => (list.some((r) => r.id === rule.id) ? list : [...list.slice(0, index), rule, ...list.slice(index)])),
      },
    })
  }

  return (
    <PermissionRuleList className="w-full max-w-lg">
      {rules.map((rule) => (
        <PermissionRule key={rule.id} effect={rule.effect}>
          <PermissionRuleEffect />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <PermissionRulePattern>{rule.pattern}</PermissionRulePattern>
            <PermissionRuleMeta>{rule.meta}</PermissionRuleMeta>
          </div>
          <PermissionRuleActions>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${rule.pattern}`} onClick={() => remove(rule)}>
              <Trash2Icon />
            </Button>
          </PermissionRuleActions>
        </PermissionRule>
      ))}
    </PermissionRuleList>
  )
}
