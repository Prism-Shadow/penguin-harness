"use client"

import * as React from "react"

import { FileIcon, Spinner, Tree, TreeGroup, TreeItem, TreeItemLabel } from "@prismshadow/penguin-kit"

// packages/kit: the files the Field migration and the flaky-e2e fix changed.
const listing: Record<string, string[]> = {
  "src/components": ["field.tsx", "sidebar.tsx"],
  test: ["field.test.tsx"],
}

/** Stands in for a request that lists one directory. */
function listDirectory(path: string) {
  return new Promise<string[]>((resolve) =>
    setTimeout(() => resolve(listing[path].map((name) => `${path}/${name}`)), 800)
  )
}

export function TreeLazy() {
  const [expanded, setExpanded] = React.useState<string[]>([])
  const [children, setChildren] = React.useState<Record<string, string[]>>({})

  function onExpandedChange(next: string[]) {
    setExpanded(next)
    for (const path of next) {
      if (children[path]) continue
      listDirectory(path).then((list) => setChildren((c) => ({ ...c, [path]: list })))
    }
  }

  return (
    <Tree aria-label="Files" expanded={expanded} onExpandedChange={onExpandedChange} className="w-full max-w-64">
      {Object.keys(listing).map((dir) => (
        <TreeItem key={dir} value={dir} branch>
          <TreeItemLabel>
            <FileIcon type="folder" open={expanded.includes(dir)} />
            {dir}
            {expanded.includes(dir) && !children[dir] ? <Spinner className="ms-auto size-3.5" /> : null}
          </TreeItemLabel>
          {children[dir] ? (
            <TreeGroup>
              {children[dir].map((file) => (
                <TreeItem key={file} value={file}>
                  <TreeItemLabel>
                    <FileIcon name={file} />
                    {file.split("/").pop()}
                  </TreeItemLabel>
                </TreeItem>
              ))}
            </TreeGroup>
          ) : null}
        </TreeItem>
      ))}
    </Tree>
  )
}
