import { BellIcon } from "lucide-react"

import { Badge, Button } from "@prismshadow/penguin-kit"

import { sessionList } from "../blocks/demo-data"

const unread = sessionList.filter((s) => s.unread).length

export default function BadgeCount() {
  return (
    <div className="flex items-center gap-6">
      <span className="relative inline-flex">
        <Button variant="outline" size="icon" aria-label={`Notifications, ${unread} unread`}>
          <BellIcon />
        </Button>
        <Badge aria-hidden="true" className="absolute -end-1.5 -top-1.5 h-4 min-w-4 px-1 text-[10px] tabular-nums">
          {unread > 99 ? "99+" : unread}
        </Badge>
      </span>
      <span className="relative inline-flex">
        <Button variant="outline" size="icon" aria-label="Notifications, new">
          <BellIcon />
        </Button>
        <Badge aria-hidden="true" className="absolute end-1 top-1 size-2 rounded-full p-0" />
      </span>
      <span className="flex items-center gap-2 text-sm">
        Scheduled tasks
        <Badge variant="outline">Beta</Badge>
      </span>
    </div>
  )
}
