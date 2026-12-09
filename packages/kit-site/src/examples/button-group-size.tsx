import { PlusIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { ButtonGroup } from "@prismshadow/penguin-kit"

export default function ButtonGroupSize() {
  return (
    <div className="flex flex-col items-start gap-8">
      <ButtonGroup>
        <Button variant="outline" size="sm">
          Files
        </Button>
        <Button variant="outline" size="sm">
          Logs
        </Button>
        <Button variant="outline" size="sm">
          Terminal
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Add">
          <PlusIcon />
        </Button>
      </ButtonGroup>
      <ButtonGroup>
        <Button variant="outline">Files</Button>
        <Button variant="outline">Logs</Button>
        <Button variant="outline">Terminal</Button>
        <Button variant="outline" size="icon" aria-label="Add">
          <PlusIcon />
        </Button>
      </ButtonGroup>
      <ButtonGroup>
        <Button variant="outline" size="lg">
          Files
        </Button>
        <Button variant="outline" size="lg">
          Logs
        </Button>
        <Button variant="outline" size="lg">
          Terminal
        </Button>
        <Button variant="outline" size="icon-lg" aria-label="Add">
          <PlusIcon />
        </Button>
      </ButtonGroup>
    </div>
  )
}
