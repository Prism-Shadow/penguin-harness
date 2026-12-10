import { Search } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@prismshadow/penguin-kit"

import { sessionList } from "../blocks/demo-data"

export function InputGroupDemo() {
  return (
    <InputGroup className="max-w-xs">
      <InputGroupInput placeholder="Search sessions…" />
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupAddon align="inline-end">{`${sessionList.length} results`}</InputGroupAddon>
    </InputGroup>
  )
}
