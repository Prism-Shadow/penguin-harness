import { SearchIcon } from "lucide-react"

import { Button, ButtonGroup, Input } from "@prismshadow/penguin-kit"

export default function ButtonGroupInput() {
  return (
    <ButtonGroup>
      <Input placeholder="Search chats…" />
      <Button variant="outline" aria-label="Search">
        <SearchIcon />
      </Button>
    </ButtonGroup>
  )
}
