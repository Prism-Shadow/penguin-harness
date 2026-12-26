# Tree

A hierarchy people expand and walk with the keyboard, such as a file tree.

Import from `@prismshadow/penguin-kit`: `Tree`, `TreeItem`, `TreeItemLabel`, `TreeGroup`.

## Props

- **Tree** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `expanded?: string[]`, `defaultExpanded?: string[]`, `onExpandedChange?: (expanded: string[]) => void`, `foldable?: boolean`
- **TreeItem** `disabled?: boolean`, `branch?: boolean`
- **TreeItemLabel** `dropTarget?: boolean`, `marked?: boolean`
- **TreeGroup** `open?: boolean`

## Usage

```tsx
import { Tree, TreeGroup, TreeItem, TreeItemLabel } from "@prismshadow/penguin-kit"
```

```tsx
<Tree aria-label="Files" defaultExpanded={["test"]}>
  <TreeItem value="test">
    <TreeItemLabel>test</TreeItemLabel>
    <TreeGroup>
      <TreeItem value="test/field.test.tsx">
        <TreeItemLabel>field.test.tsx</TreeItemLabel>
      </TreeItem>
    </TreeGroup>
  </TreeItem>
</Tree>
```

Name the tree with `aria-label`.

## Composition

```text
Tree
└── TreeItem
    ├── TreeItemLabel
    └── TreeGroup
        └── TreeItem
```

`TreeItemLabel` is the row you see and click. An item with a `TreeGroup` is a branch.

## A whole example

```tsx
import { FileIcon, Tree, TreeGroup, TreeItem, TreeItemLabel } from "@prismshadow/penguin-kit"

// packages/kit, with the files the Field migration and the flaky-e2e fix changed.
export function TreeDemo() {
  return (
    <Tree
      aria-label="Files"
      defaultExpanded={["src", "src/components"]}
      defaultValue="src/components/field.tsx"
      className="w-full max-w-64"
    >
      <TreeItem value="src">
        <TreeItemLabel>
          <FileIcon type="folder" />
          src
        </TreeItemLabel>
        <TreeGroup>
          <TreeItem value="src/components">
            <TreeItemLabel>
              <FileIcon type="folder" />
              components
            </TreeItemLabel>
            <TreeGroup>
              <TreeItem value="src/components/field.tsx">
                <TreeItemLabel>
                  <FileIcon name="field.tsx" />
                  field.tsx
                </TreeItemLabel>
              </TreeItem>
              <TreeItem value="src/components/sidebar.tsx">
                <TreeItemLabel>
                  <FileIcon name="sidebar.tsx" />
                  sidebar.tsx
                </TreeItemLabel>
              </TreeItem>
            </TreeGroup>
          </TreeItem>
        </TreeGroup>
      </TreeItem>
      <TreeItem value="test">
        <TreeItemLabel>
          <FileIcon type="folder" />
          test
        </TreeItemLabel>
        <TreeGroup>
          <TreeItem value="test/field.test.tsx">
            <TreeItemLabel>
              <FileIcon name="field.test.tsx" />
              field.test.tsx
            </TreeItemLabel>
          </TreeItem>
        </TreeGroup>
      </TreeItem>
      <TreeItem value="package.json">
        <TreeItemLabel>
          <FileIcon name="package.json" />
          package.json
        </TreeItemLabel>
      </TreeItem>
    </Tree>
  )
}
```
