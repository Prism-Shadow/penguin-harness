import { CalendarDaysIcon, FileTextIcon, ImagesIcon } from "lucide-react"

import { IconTile } from "@prismshadow/penguin-kit"

const kinds = [
  { name: "Documents", icon: FileTextIcon, color: "blue" },
  { name: "Pictures", icon: ImagesIcon, color: "violet" },
  { name: "Calendar", icon: CalendarDaysIcon, color: "teal" },
] as const

export function IconTileColor() {
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      {kinds.map((kind) => (
        <span key={kind.name} className="flex items-center gap-2">
          <IconTile color={kind.color}>
            <kind.icon />
          </IconTile>
          {kind.name}
        </span>
      ))}
    </div>
  )
}
