import { RotateCwIcon, TriangleAlertIcon } from "lucide-react"

import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit"

export default function EmptyError() {
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="text-destructive">
          <TriangleAlertIcon />
        </EmptyMedia>
        <EmptyTitle>Sessions failed to load</EmptyTitle>
        <EmptyDescription>The server did not answer. Check that it is running, then try again.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm">
          <RotateCwIcon />
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  )
}
