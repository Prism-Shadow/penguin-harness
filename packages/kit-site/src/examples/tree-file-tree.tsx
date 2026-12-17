"use client"

import * as React from "react"

import { FileIcon, Tree, TreeGroup, TreeItem, TreeItemLabel } from "@prismshadow/penguin-kit"

interface Entry {
  name: string
  children?: Entry[]
}

// The penguin-harness repository, with the files the Field migration changed in packages/kit.
const files: Entry[] = [
  {
    name: "packages",
    children: [
      {
        name: "kit",
        children: [
          { name: "src", children: [{ name: "components", children: [{ name: "field.tsx" }] }] },
          { name: "test", children: [{ name: "field.test.tsx" }] },
          { name: "package.json" },
          { name: "tsconfig.json" },
        ],
      },
    ],
  },
  { name: ".github", children: [{ name: "workflows", children: [{ name: "release.yml" }] }] },
  { name: "README.md" },
  { name: "install.sh" },
  { name: "pnpm-lock.yaml" },
]

function Entries({ entries, parent }: { entries: Entry[]; parent: string }) {
  return entries.map((entry) => {
    const path = parent ? `${parent}/${entry.name}` : entry.name
    const folder = entry.children !== undefined
    return (
      <TreeItem key={path} value={path}>
        <TreeItemLabel title={path}>
          <FileIcon type={folder ? "folder" : "file"} name={entry.name} variant="color" />
          <span className="truncate">{entry.name}</span>
        </TreeItemLabel>
        {folder ? (
          <TreeGroup>
            <Entries entries={entry.children!} parent={path} />
          </TreeGroup>
        ) : null}
      </TreeItem>
    )
  })
}

export function TreeFileTree() {
  const [selected, setSelected] = React.useState("packages/kit/src/components/field.tsx")
  return (
    <div className="flex w-full max-w-64 flex-col gap-2">
      <Tree
        aria-label="Repository"
        value={selected}
        onValueChange={setSelected}
        defaultExpanded={["packages", "packages/kit", "packages/kit/src", "packages/kit/src/components"]}
      >
        <Entries entries={files} parent="" />
      </Tree>
      <p className="text-muted-foreground truncate text-xs">
        Selected: <code className="font-mono">{selected}</code>
      </p>
    </div>
  )
}
