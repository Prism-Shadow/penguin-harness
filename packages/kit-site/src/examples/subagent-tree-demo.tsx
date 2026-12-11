"use client"

import * as React from "react"
import { BotIcon, EyeIcon, SearchIcon, WrenchIcon } from "lucide-react"

import {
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
            <BotIcon />
          </SubagentChipAvatar>
          <SubagentChipName>Lead</SubagentChipName>
          <SubagentTreeMeta>{usd(agents.lead.cost)}</SubagentTreeMeta>
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="planner" status="done">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <SearchIcon />
              </SubagentChipAvatar>
              <SubagentChipName>Planner</SubagentChipName>
              <SubagentChipTag>{agents.planner.tag}</SubagentChipTag>
              <SubagentTreeMeta>{usd(agents.planner.cost)}</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="coder" status={rollupSubagentStatus(["waiting", "running"])}>
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <WrenchIcon />
              </SubagentChipAvatar>
              <SubagentChipName>Coder</SubagentChipName>
              <SubagentChipTag>{agents.coder.tag}</SubagentChipTag>
              <SubagentTreeMeta>{usd(agents.coder.cost)}</SubagentTreeMeta>
            </SubagentTreeRow>
            <TreeGroup>
              <SubagentTreeItem value="reviewer" status="running">
                <SubagentTreeRow>
                  <SubagentChipAvatar>
                    <EyeIcon />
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
                <WrenchIcon />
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
