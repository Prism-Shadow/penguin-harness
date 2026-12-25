import { BlocksIcon } from "lucide-react"

import { CornerMark, IconTile, StatusIcon } from "@prismshadow/penguin-kit"

const states = [
  { status: "running", label: "Installing" },
  { status: "success", label: "Installed" },
  { status: "warning", label: "Not installed" },
] as const

export function CornerMarkLarge() {
  return (
    <div className="flex items-center gap-6">
      {states.map(({ status, label }) => (
        <span key={status} role="img" className="relative inline-flex" aria-label={label}>
          <IconTile>
            <BlocksIcon />
          </IconTile>
          <CornerMark corner="top-start" size="lg">
            <StatusIcon status={status} />
          </CornerMark>
        </span>
      ))}
    </div>
  )
}
