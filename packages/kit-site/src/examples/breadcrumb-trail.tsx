import { BreadcrumbTrail, type BreadcrumbTrailItem } from "@prismshadow/penguin-kit"

const path: BreadcrumbTrailItem[] = [
  { label: "Workspace", href: "#" },
  { label: "penguin-harness", href: "#" },
  { label: "packages", href: "#" },
  { label: "kit", href: "#" },
  { label: "src", href: "#" },
  { label: "components", href: "#" },
  { label: "breadcrumb.tsx" },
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
