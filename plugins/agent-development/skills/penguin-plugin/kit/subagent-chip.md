# Subagent Chip

The row a spawned subagent leaves in its parent’s conversation, with its status.

Import from `@prismshadow/penguin-kit`: `SubagentChip`, `SubagentChipAvatar`, `SubagentChipName`, `SubagentChipTag`, `SubagentChipDescription`, `SubagentChipMeta`.

## Props

- **SubagentChip** `status?: "done" | "error" | "running" | "waiting"`

## Usage

```tsx
import {
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipName,
  SubagentChipTag,
} from "@prismshadow/penguin-kit"
import { SearchIcon } from "lucide-react"
```

```tsx
<SubagentChip status="running" onClick={() => console.log("open")}>
  <SubagentChipAvatar>
    <SearchIcon />
  </SubagentChipAvatar>
  <SubagentChipName>Reviewer</SubagentChipName>
  <SubagentChipTag>e04b</SubagentChipTag>
</SubagentChip>
```

## Composition

```text
SubagentChip
├── SubagentChipAvatar
├── SubagentChipName
├── SubagentChipTag
├── SubagentChipDescription
└── SubagentChipMeta
```
