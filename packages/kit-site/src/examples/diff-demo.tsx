import { Diff, DiffContent, DiffHeader, DiffStat, DiffTitle } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const file = sessions.fixFlaky.files?.[2]

const before = `export function sidebarItemProps(id: string) {
  return {
    "data-slot": "sidebar-menu-item",
    "data-id": id,
  }
}
`

const after = `export function sidebarItemProps(id: string, active: boolean) {
  return {
    "data-slot": "sidebar-menu-item",
    "data-id": id,
    "data-active": active || undefined,
  }
}
`

export function DiffDemo() {
  return (
    <Diff before={before} after={after} language="tsx" className="w-full max-w-2xl">
      <DiffHeader>
        <DiffTitle>{file?.path}</DiffTitle>
        <DiffStat />
      </DiffHeader>
      <DiffContent />
    </Diff>
  )
}
