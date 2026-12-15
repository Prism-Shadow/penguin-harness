import {
  AgentAvatar,
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipMeta,
  SubagentChipName,
  SubagentChipTag,
} from "@prismshadow/penguin-kit"

import { fixFlakyAgents as agents, sessions, usd } from "../blocks/demo-data"

// The spec the Reviewer reads, by its file name so the line has room for it.
const spec = sessions.fixFlaky.files![1].path.split("/").pop()

// The subagents of the flaky-e2e session: the Coder waits for its push to be approved.
export function SubagentChipDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <SubagentChip status="running">
        <SubagentChipAvatar>
          <AgentAvatar id="agent_reviewer" size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>Reviewer</SubagentChipName>
        <SubagentChipTag>{agents.reviewer.tag}</SubagentChipTag>
        <SubagentChipDescription>
          Reading <code className="font-mono">{spec}</code>
        </SubagentChipDescription>
      </SubagentChip>
      <SubagentChip status="waiting">
        <SubagentChipAvatar>
          <AgentAvatar id="agent_coder" size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>Coder</SubagentChipName>
        <SubagentChipTag>{agents.coder.tag}</SubagentChipTag>
        <SubagentChipDescription>Waiting for approval</SubagentChipDescription>
      </SubagentChip>
      <SubagentChip status="done">
        <SubagentChipAvatar>
          <AgentAvatar id="agent_planner" size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>Planner</SubagentChipName>
        <SubagentChipTag>{agents.planner.tag}</SubagentChipTag>
        <SubagentChipMeta>{usd(agents.planner.cost)}</SubagentChipMeta>
      </SubagentChip>
      <SubagentChip status="error">
        <SubagentChipAvatar>
          <AgentAvatar id="agent_coder" size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>Coder</SubagentChipName>
        <SubagentChipTag>{agents.failedCoder.tag}</SubagentChipTag>
      </SubagentChip>
    </div>
  )
}
