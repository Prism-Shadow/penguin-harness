import { ArrowUpIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"

export default function ButtonRounded() {
  return (
    <div className="flex gap-2">
      <Button shape="pill">Get started</Button>
      <Button
        variant="outline"
        size="icon"
        shape="pill"
        aria-label="Scroll to top"
      >
        <ArrowUpIcon />
      </Button>
    </div>
  )
}
