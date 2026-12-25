# Subagent Tree

Every agent in a run and who started whom, with each one’s status and cost.

Import from `@prismshadow/penguin-kit`: `SubagentTree`, `SubagentTreeItem`, `SubagentTreeRow`, `SubagentTreeMeta`, `rollupSubagentStatus`.

## Props

- **SubagentTree** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `expanded?: string[]`, `defaultExpanded?: string[]`, `onExpandedChange?: (expanded: string[]) => void`
- **SubagentTreeItem** `disabled?: boolean`, `branch?: boolean`, `status?: "done" | "error" | "running" | "stopped" | "waiting"`
- **SubagentTreeRow** `dropTarget?: boolean`, `marked?: boolean`, `statusLabel?`

## Usage

```tsx
import {
  rollupSubagentStatus,
  SubagentChipName,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
  TreeGroup,
} from "@prismshadow/penguin-kit"
```

```tsx
<SubagentTree onValueChange={(agent) => console.log("open", agent)} defaultExpanded={["lead"]}>
  <SubagentTreeItem value="lead" status={rollupSubagentStatus(["done", "waiting"])}>
    <SubagentTreeRow>
      <SubagentChipName>Lead</SubagentChipName>
      <SubagentTreeMeta>$0.18</SubagentTreeMeta>
    </SubagentTreeRow>
    <TreeGroup>
      <SubagentTreeItem value="coder" status="waiting">
        <SubagentTreeRow>
          <SubagentChipName>Coder</SubagentChipName>
        </SubagentTreeRow>
      </SubagentTreeItem>
    </TreeGroup>
  </SubagentTreeItem>
</SubagentTree>
```

## Composition

```text
SubagentTree
└── SubagentTreeItem
    ├── SubagentTreeRow
    │   ├── SubagentChipAvatar, SubagentChipName, SubagentChipTag
    │   └── SubagentTreeMeta
    └── TreeGroup
        └── SubagentTreeItem
```
