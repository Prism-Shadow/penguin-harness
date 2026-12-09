import { PlusIcon } from "lucide-react"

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

export default function EmptyAvatarGroup() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <div className="flex -space-x-2 *:data-[slot=avatar]:size-12 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background *:data-[slot=avatar]:grayscale">
            <Avatar>
              <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mira Chen" />
              <AvatarFallback>MC</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarImage
                src={`${import.meta.env.BASE_URL}avatars/03.png`}
                alt="Leo Park"
              />
              <AvatarFallback>LP</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarImage
                src={`${import.meta.env.BASE_URL}avatars/10.png`}
                alt="Ada Wu"
              />
              <AvatarFallback>AW</AvatarFallback>
            </Avatar>
          </div>
        </EmptyMedia>
        <EmptyTitle>3 teammates not invited</EmptyTitle>
        <EmptyDescription>
          Mira, Leo and Ada can’t see this Project yet.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm">
          <PlusIcon />
          Invite them
        </Button>
      </EmptyContent>
    </Empty>
  )
}
