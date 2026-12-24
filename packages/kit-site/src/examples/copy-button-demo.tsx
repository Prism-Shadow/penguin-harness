"use client"

import { CopyButton, InputGroup, InputGroupAddon, InputGroupInput } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const command = sessions.fixFlaky.waitingFor?.command ?? ""

export default function CopyButtonDemo() {
  return (
    <InputGroup className="max-w-sm">
      <InputGroupInput readOnly value={command} aria-label="Command" className="font-mono" />
      <InputGroupAddon align="inline-end">
        <CopyButton value={command} size="icon-xs" />
      </InputGroupAddon>
    </InputGroup>
  )
}
