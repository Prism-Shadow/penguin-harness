import { EntityIcon } from "@prismshadow/penguin-kit"
import { ActivityIcon, ChartColumnIcon, PuzzleIcon, ServerIcon } from "lucide-react"

// Stable ids, as an app or workbench has: the id picks the drawing and the tint, not the name.
const apps = ["wb_release_calendar", "wb_onboarding", "wb_changelog_board", "wb_invoices", "wb_corpus", "wb_citation_check"]

export function AvatarEntityIcon() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-center gap-3">
        {apps.map((id) => (
          <EntityIcon key={id} seed={id} className="size-12" />
        ))}
      </div>
      {/* Built-in apps: a drawing and a tone chosen for what each one is, on the same tile. */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <EntityIcon icon={PuzzleIcon} tone="amber" className="size-12" />
        <EntityIcon icon={ServerIcon} tone="teal" className="size-12" />
        <EntityIcon icon={ChartColumnIcon} tone="green" className="size-12" />
        <EntityIcon icon={ActivityIcon} tone="red" className="size-12" />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <EntityIcon seed={apps[0]} className="size-4" />
        <EntityIcon seed={apps[0]} className="size-5" />
        <EntityIcon seed={apps[0]} />
        <EntityIcon />
        <EntityIcon kind="provider" />
        <EntityIcon kind="site" />
      </div>
    </div>
  )
}
