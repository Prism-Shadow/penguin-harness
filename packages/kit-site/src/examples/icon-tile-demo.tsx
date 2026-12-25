import { BlocksIcon, HexagonIcon, PlusIcon } from "lucide-react"

import { IconTile } from "@prismshadow/penguin-kit"

export function IconTileDemo() {
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      <span className="flex items-center gap-2">
        <IconTile>
          <BlocksIcon />
        </IconTile>
        Skills
      </span>
      <span className="flex items-center gap-2">
        <IconTile variant="dashed">
          <PlusIcon />
        </IconTile>
        Choose a picture
      </span>
      <span className="flex items-center gap-2">
        <IconTile variant="brand" size={24}>
          <HexagonIcon />
        </IconTile>
        Hexagon Labs
      </span>
    </div>
  )
}
