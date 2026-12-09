"use client"

import * as React from "react"
import { BotIcon, FileTextIcon, SearchIcon, TestTubeIcon, WrenchIcon } from "lucide-react"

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

export function SubagentTreeDemo() {
  // The selected row is the agent whose conversation is open beside the tree.
  const [open, setOpen] = React.useState("lead")
  return (
    <SubagentTree
      value={open}
      onValueChange={setOpen}
      defaultExpanded={["lead", "fixer"]}
      className="w-full max-w-sm"
    >
      <SubagentTreeItem value="lead" status={rollupSubagentStatus(["done", "waiting", "running", "error"])}>
        <SubagentTreeRow>
          <SubagentChipAvatar>
            <BotIcon />
          </SubagentChipAvatar>
          <SubagentChipName>Lead</SubagentChipName>
          <SubagentTreeMeta>$0.42</SubagentTreeMeta>
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="researcher" status="done">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <SearchIcon />
              </SubagentChipAvatar>
              <SubagentChipName>Researcher</SubagentChipName>
              <SubagentChipTag>a3f9</SubagentChipTag>
              <SubagentTreeMeta>$0.31</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="fixer" status={rollupSubagentStatus(["waiting", "running"])}>
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <WrenchIcon />
              </SubagentChipAvatar>
              <SubagentChipName>Fixer</SubagentChipName>
              <SubagentChipTag>7c21</SubagentChipTag>
              <SubagentTreeMeta>$0.84</SubagentTreeMeta>
            </SubagentTreeRow>
            <TreeGroup>
              <SubagentTreeItem value="tests" status="running">
                <SubagentTreeRow>
                  <SubagentChipAvatar>
                    <TestTubeIcon />
                  </SubagentChipAvatar>
                  <SubagentChipName>Test runner</SubagentChipName>
                  <SubagentChipTag>e04b</SubagentChipTag>
                  <SubagentTreeMeta>$0.12</SubagentTreeMeta>
                </SubagentTreeRow>
              </SubagentTreeItem>
            </TreeGroup>
          </SubagentTreeItem>
          <SubagentTreeItem value="notes" status="error">
            <SubagentTreeRow>
              <SubagentChipAvatar>
                <FileTextIcon />
              </SubagentChipAvatar>
              <SubagentChipName>Release notes</SubagentChipName>
              <SubagentChipTag>19d2</SubagentChipTag>
              <SubagentTreeMeta>$0.05</SubagentTreeMeta>
            </SubagentTreeRow>
          </SubagentTreeItem>
        </TreeGroup>
      </SubagentTreeItem>
    </SubagentTree>
  )
}
