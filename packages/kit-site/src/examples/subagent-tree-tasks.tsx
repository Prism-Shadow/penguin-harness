"use client"

import * as React from "react"
import {
  AgentAvatar,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
  TreeGroup,
} from "@prismshadow/penguin-kit"

// The two Coders are named by their task; the Researcher's task stands after its name.
export function SubagentTreeTasks() {
  const [open, setOpen] = React.useState("research")
  return (
    <SubagentTree foldable={false} value={open} onValueChange={setOpen} className="w-full max-w-sm">
      <SubagentTreeItem value="lead" status="running">
        <SubagentTreeRow>
          <SubagentChipAvatar>
            <AgentAvatar id="agent_supervisor" size="sm" />
          </SubagentChipAvatar>
          <SubagentChipName>Lead</SubagentChipName>
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="research" status="done">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_researcher" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>Researcher</SubagentChipName>
              <SubagentChipDescription className="max-sm:hidden">Find the tide tables</SubagentChipDescription>
              <SubagentTreeMeta>1m 4s</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="fix-1" status="running">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_coder" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>Load the harbour map in layers</SubagentChipName>
              <SubagentTreeMeta>42s</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="fix-2" status="waiting">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <AgentAvatar id="agent_coder" size="sm" />
              </SubagentChipAvatar>
              <SubagentChipName>Correct the reading of buoy 4</SubagentChipName>
              <SubagentTreeMeta>18s</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
        </TreeGroup>
      </SubagentTreeItem>
    </SubagentTree>
  )
}
