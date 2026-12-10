import { EyeIcon, SearchIcon, WrenchIcon } from "lucide-react"

import {
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  SubagentChipTag,
} from "@prismshadow/penguin-kit"

// The subagents of the flaky-e2e session: the Coder waits for its push to be approved.
export function SubagentChipDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <SubagentChip status="running">
        <SubagentChipAvatar>
          <EyeIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Reviewer</SubagentChipName>
        <SubagentChipTag>e04b</SubagentChipTag>
        <SubagentChipDescription>
          Reading <code className="font-mono">packages/web/test/session-list.spec.ts</code>
        </SubagentChipDescription>
      </SubagentChip>
      <SubagentChip status="waiting">
        <SubagentChipAvatar>
          <WrenchIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Coder</SubagentChipName>
        <SubagentChipTag>7c21</SubagentChipTag>
        <SubagentChipDescription>Waiting for approval</SubagentChipDescription>
      </SubagentChip>
      <SubagentChip status="done">
        <SubagentChipAvatar>
          <SearchIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Planner</SubagentChipName>
        <SubagentChipTag>a3f9</SubagentChipTag>
      </SubagentChip>
      <SubagentChip status="error">
        <SubagentChipAvatar>
          <WrenchIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Coder</SubagentChipName>
        <SubagentChipTag>19d2</SubagentChipTag>
      </SubagentChip>
    </div>
  )
}
