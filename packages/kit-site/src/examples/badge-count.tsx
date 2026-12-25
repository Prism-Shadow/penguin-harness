import { BellIcon } from "lucide-react"

import { Badge, Button, CornerDot } from "@prismshadow/penguin-kit"

import { sessionList } from "../blocks/demo-data"

const unread = sessionList.filter((s) => s.unread).length

export default function BadgeCount() {
  return (
    <div className="flex items-center gap-6">
      <span className="relative inline-flex">
        <Button variant="outline" size="icon" aria-label={`Notifications, ${unread} unread`}>
          <BellIcon />
        </Button>
        <Badge aria-hidden="true" className="absolute -end-4 -top-2 tabular-nums">
          {unread > 99 ? "99+" : unread}
        </Badge>
      </span>
      <Button variant="outline" size="icon" className="relative" aria-label="Notifications, new">
        <BellIcon />
        <CornerDot />
      </Button>
      <span className="flex items-center gap-2 text-sm">
        Scheduled tasks
        <Badge variant="outline">Beta</Badge>
      </span>
    </div>
  )
}
