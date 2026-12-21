import { EntityIcon } from "@prismshadow/penguin-kit"
import { DatabaseIcon } from "lucide-react"

export function AvatarEntityIcon() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <EntityIcon kind="provider" className="size-12" />
      <EntityIcon kind="site" className="size-12" />
      <EntityIcon kind="provider" icon={DatabaseIcon} className="size-12" />
      <EntityIcon kind="site" />
      <EntityIcon kind="site" className="size-5" />
    </div>
  )
}
