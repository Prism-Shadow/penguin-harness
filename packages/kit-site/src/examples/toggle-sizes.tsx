import { PinIcon, StarIcon } from "lucide-react"

import { Toggle } from "@prismshadow/penguin-kit"

export function ToggleSizes() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Toggle variant="outline" aria-label="Toggle extra small" size="xs">
        Extra small
      </Toggle>
      <Toggle variant="outline" aria-label="Toggle small" size="sm">
        Small
      </Toggle>
      <Toggle variant="outline" aria-label="Toggle default" size="default">
        Default
      </Toggle>
      <Toggle variant="outline" aria-label="Toggle large" size="lg">
        Large
      </Toggle>
      <Toggle aria-label="Pin" size="icon-sm" filled>
        <PinIcon />
      </Toggle>
      <Toggle aria-label="Star" size="icon" filled>
        <StarIcon />
      </Toggle>
    </div>
  )
}
