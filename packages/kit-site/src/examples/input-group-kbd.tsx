import { SearchIcon } from "lucide-react"

import { InputGroup, InputGroupAddon, InputGroupInput, Kbd, KbdGroup } from "@prismshadow/penguin-kit"

export function InputGroupKbd() {
  return (
    <InputGroup className="max-w-sm">
      <InputGroupInput placeholder="Search chats…" />
      <InputGroupAddon>
        <SearchIcon className="text-muted-foreground" />
      </InputGroupAddon>
      <InputGroupAddon align="inline-end">
        <KbdGroup><Kbd>⌘</Kbd><Kbd>K</Kbd></KbdGroup>
      </InputGroupAddon>
    </InputGroup>
  )
}
