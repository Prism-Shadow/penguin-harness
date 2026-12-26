import { CalendarPlusIcon } from "lucide-react"

import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit"

export function EmptyColor() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia color="teal">
          <CalendarPlusIcon />
        </EmptyMedia>
        <EmptyTitle>No events yet</EmptyTitle>
        <EmptyDescription>Add the first one, and the team sees it here.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button>Add an event</Button>
      </EmptyContent>
    </Empty>
  )
}
