import { CircleFadingArrowUpIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"

export default function ButtonIcon() {
  return (
    <Button variant="outline" size="icon" aria-label="Check for updates">
      <CircleFadingArrowUpIcon />
    </Button>
  )
}
