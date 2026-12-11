import { SearchIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { ButtonGroup } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

export default function ButtonGroupInput() {
  return (
    <ButtonGroup>
      <Input placeholder="Search sessions…" />
      <Button variant="outline" aria-label="Search">
        <SearchIcon />
      </Button>
    </ButtonGroup>
  )
}
