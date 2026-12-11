import { BreadcrumbTrail, type BreadcrumbTrailItem } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// packages/kit/src/components/field.tsx, the first file the migrate session changed, in its Project.
const { project, files } = sessions.migrate
const segments = files![0].path.split("/")
const path: BreadcrumbTrailItem[] = [
  { label: "Workspace", href: "#" },
  { label: project, href: "#" },
  ...segments.map((label, i) => (i < segments.length - 1 ? { label, href: "#" } : { label })),
]

export default function BreadcrumbTrailDemo() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <div className="min-w-48 max-w-full resize-x overflow-hidden rounded-lg border p-3">
        <BreadcrumbTrail items={path} aria-label="File path" />
      </div>
      <p className="text-muted-foreground text-sm">Drag the box’s corner to narrow it.</p>
      <div className="w-72 max-w-full rounded-lg border p-3">
        <BreadcrumbTrail items={path} aria-label="File path, narrow" />
      </div>
    </div>
  )
}
