import { BotIcon, SearchIcon, TestTubeIcon, WrenchIcon } from "lucide-react"

import {
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  SubagentChipTag,
} from "@prismshadow/penguin-kit"

export function SubagentChipDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <SubagentChip status="running">
        <SubagentChipAvatar>
          <SearchIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Researcher</SubagentChipName>
        <SubagentChipTag>a3f9</SubagentChipTag>
        <SubagentChipDescription>Reading scripts/optimize-images.ts</SubagentChipDescription>
      </SubagentChip>
      <SubagentChip status="waiting">
        <SubagentChipAvatar>
          <WrenchIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Fixer</SubagentChipName>
        <SubagentChipTag>7c21</SubagentChipTag>
        <SubagentChipDescription>Waiting for approval</SubagentChipDescription>
      </SubagentChip>
      <SubagentChip status="done">
        <SubagentChipAvatar>
          <TestTubeIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Test runner</SubagentChipName>
        <SubagentChipTag>e04b</SubagentChipTag>
      </SubagentChip>
      <SubagentChip status="error">
        <SubagentChipAvatar>
          <BotIcon />
        </SubagentChipAvatar>
        <SubagentChipName>Release notes</SubagentChipName>
        <SubagentChipTag>19d2</SubagentChipTag>
      </SubagentChip>
    </div>
  )
}
