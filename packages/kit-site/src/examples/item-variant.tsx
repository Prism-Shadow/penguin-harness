import { ServerIcon } from "lucide-react"

import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

import { activeSessions, machines, type SessionStatus } from "../blocks/demo-data"

// This machine's sessions by state: one running, one waiting.
const onThisMac = (status: SessionStatus) => activeSessions.filter((s) => s.machine === "local" && s.status === status).length

export function ItemVariant() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <Item>
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{machines.buildBox.name}</ItemTitle>
          <ItemDescription>{`${machines.buildBox.sessions} sessions running`}</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>This machine</ItemTitle>
          <ItemDescription>{`${onThisMac("running")} session running, ${onThisMac("waiting")} waiting`}</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="muted">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{machines.gpuRunner.name}</ItemTitle>
          <ItemDescription>{`Offline, last seen ${machines.gpuRunner.lastSeen.en}`}</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  )
}
