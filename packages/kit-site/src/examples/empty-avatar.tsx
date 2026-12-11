import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit"

import { teammates } from "../blocks/demo-data"

const { leo } = teammates

export default function EmptyAvatar() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="default">
          <Avatar className="size-12">
            <AvatarImage
              src={`${import.meta.env.BASE_URL}${leo.avatar}`}
              className="grayscale"
            />
            <AvatarFallback>{leo.initials}</AvatarFallback>
          </Avatar>
        </EmptyMedia>
        <EmptyTitle>{`${leo.name} is offline`}</EmptyTitle>
        <EmptyDescription>They’ll see it when they’re back.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm">Leave message</Button>
      </EmptyContent>
    </Empty>
  )
}
