"use client"

import * as React from "react"
import {
  AgentAvatar,
  rollupSubagentStatus,
  SubagentChipAvatar,
  SubagentChipName,
  SubagentChipTag,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
  TreeGroup,
} from "@prismshadow/penguin-kit"

import { fixFlakyAgents as agents, usd } from "../blocks/demo-data"

// The flaky-e2e session's agents: the Coder waits for its push to be approved.
export function SubagentTreeDemo() {
  // The selected row is the agent whose conversation is open beside the tree.
  const [open, setOpen] = React.useState("lead")
  return (
    <SubagentTree
      value={open}
      onValueChange={setOpen}
      defaultExpanded={["lead", "coder"]}
      className="w-full max-w-sm"
    >
      <SubagentTreeItem value="lead" status={rollupSubagentStatus(["done", "waiting", "running", "error"])}>
        <SubagentTreeRow>
          <SubagentChipAvatar>
            <AgentAvatar id="agent_supervisor" size="sm" />
          </SubagentChipAvatar>
          <SubagentChipName>Lead</SubagentChipName>
          <SubagentTreeMeta>{usd(agents.lead.cost)}</SubagentTreeMeta>
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="planner" status="done">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_planner" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>Planner</SubagentChipName>
              <SubagentChipTag>{agents.planner.tag}</SubagentChipTag>
              <SubagentTreeMeta>{usd(agents.planner.cost)}</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="coder" status={rollupSubagentStatus(["waiting", "running"])}>
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_coder" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>Coder</SubagentChipName>
              <SubagentChipTag>{agents.coder.tag}</SubagentChipTag>
              <SubagentTreeMeta>{usd(agents.coder.cost)}</SubagentTreeMeta>
            </SubagentTreeRow>
            <TreeGroup>
              <SubagentTreeItem value="reviewer" status="running">
                <SubagentTreeRow>
                  <SubagentChipAvatar>
                    <AgentAvatar id="agent_reviewer" size="sm" />
                  </SubagentChipAvatar>
                  <SubagentChipName>Reviewer</SubagentChipName>
                  <SubagentChipTag>{agents.reviewer.tag}</SubagentChipTag>
                  <SubagentTreeMeta>{usd(agents.reviewer.cost)}</SubagentTreeMeta>
                </SubagentTreeRow>
              </SubagentTreeItem>
            </TreeGroup>
          </SubagentTreeItem>
          <SubagentTreeItem value="failed-coder" status="error">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_coder" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>Coder</SubagentChipName>
              <SubagentChipTag>{agents.failedCoder.tag}</SubagentChipTag>
              <SubagentTreeMeta>{usd(agents.failedCoder.cost)}</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
        </TreeGroup>
      </SubagentTreeItem>
    </SubagentTree>
  )
}
