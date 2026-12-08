import { GitBranchIcon, GitForkIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"

export default function ButtonWithIcon() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline">
        <GitBranchIcon data-icon="inline-start" /> New branch
      </Button>
      <Button variant="outline">
        Fork session
        <GitForkIcon data-icon="inline-end" />
      </Button>
    </div>
  )
}
