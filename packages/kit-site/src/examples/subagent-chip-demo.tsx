import {
  AgentAvatar,
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipMeta,
  SubagentChipName,
  SubagentChipTag,
  Truncate,
} from "@prismshadow/penguin-kit"

import { fixFlakyAgents as agents, sessions, usd } from "../blocks/demo-data"

// The spec the Reviewer reads, as a whole path: the path rule cuts its directories first, so the
// file name and its extension stay.
const spec = sessions.fixFlaky.files![1].path

// The subagents of the flaky-e2e session: the Coder waits for its push to be approved.
export function SubagentChipDemo() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-2">
      <SubagentChip status="running">
        <SubagentChipAvatar>
          <AgentAvatar id="agent_reviewer" size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>Reviewer</SubagentChipName>
        <SubagentChipTag>{agents.reviewer.tag}</SubagentChipTag>
        <SubagentChipDescription className="flex items-baseline gap-[0.3em]">
          <span className="shrink-0">Reading</span>
          <Truncate position="middle" lang="en" className="min-w-0 font-mono text-[0.93em]">
            {spec}
          </Truncate>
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
