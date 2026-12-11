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
