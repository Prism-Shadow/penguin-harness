import { BreadcrumbTrail, Card, CardContent, type BreadcrumbTrailItem } from "@prismshadow/penguin-kit"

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
      <Card size="sm" className="max-w-full min-w-48 resize-x">
        <CardContent>
          <BreadcrumbTrail items={path} aria-label="File path" />
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-sm">Drag the box’s corner to narrow it.</p>
      <Card size="sm" className="w-72 max-w-full">
        <CardContent>
          <BreadcrumbTrail items={path} aria-label="File path, narrow" />
        </CardContent>
      </Card>
    </div>
  )
}
