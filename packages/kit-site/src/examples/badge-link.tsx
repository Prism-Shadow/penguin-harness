import { ArrowUpRightIcon } from "lucide-react"

import { Badge } from "@prismshadow/penguin-kit"

export function BadgeAsLink() {
  return (
    <Badge render={<a href="#link" />}>
      Open Link <ArrowUpRightIcon data-icon="inline-end" />
    </Badge>
  )
}
