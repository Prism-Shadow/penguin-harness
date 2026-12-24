"use client"

import { CopyButton, Item, ItemActions, ItemContent } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const command = sessions.fixFlaky.waitingFor?.command ?? ""

export default function CopyButtonDemo() {
  return (
    <Item variant="outline" size="xs" className="max-w-sm">
      <ItemContent>
        <code className="font-mono text-xs">{command}</code>
      </ItemContent>
      <ItemActions>
        <CopyButton value={command} size="icon-xs" />
      </ItemActions>
    </Item>
  )
}
