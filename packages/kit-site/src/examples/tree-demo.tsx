import { FileIcon, Tree, TreeGroup, TreeItem, TreeItemLabel } from "@prismshadow/penguin-kit"

export function TreeDemo() {
  return (
    <Tree
      aria-label="Files"
      defaultExpanded={["src", "src/components"]}
      defaultValue="src/components/button.tsx"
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
              <TreeItem value="src/components/button.tsx">
                <TreeItemLabel>
                  <FileIcon name="button.tsx" />
                  button.tsx
                </TreeItemLabel>
              </TreeItem>
              <TreeItem value="src/components/dialog.tsx">
                <TreeItemLabel>
                  <FileIcon name="dialog.tsx" />
                  dialog.tsx
                </TreeItemLabel>
              </TreeItem>
            </TreeGroup>
          </TreeItem>
          <TreeItem value="src/styles">
            <TreeItemLabel>
              <FileIcon type="folder" />
              styles
            </TreeItemLabel>
            <TreeGroup>
              <TreeItem value="src/styles/tokens.css">
                <TreeItemLabel>
                  <FileIcon name="tokens.css" />
                  tokens.css
                </TreeItemLabel>
              </TreeItem>
            </TreeGroup>
          </TreeItem>
          <TreeItem value="src/index.ts">
            <TreeItemLabel>
              <FileIcon name="index.ts" />
              index.ts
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
      <TreeItem value="README.md">
        <TreeItemLabel>
          <FileIcon name="README.md" />
          README.md
        </TreeItemLabel>
      </TreeItem>
    </Tree>
  )
}
