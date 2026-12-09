"use client"

import * as React from "react"

import { FileIcon, Spinner, Tree, TreeGroup, TreeItem, TreeItemLabel } from "@prismshadow/penguin-kit"

/** Stands in for a request that lists one directory. */
function listDirectory(path: string) {
  return new Promise<string[]>((resolve) =>
    setTimeout(() => resolve([`${path}/notes.md`, `${path}/plan.md`]), 800)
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
    <Tree aria-label="Workspace" expanded={expanded} onExpandedChange={onExpandedChange} className="w-full max-w-64">
      {["docs", "drafts"].map((dir) => (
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
