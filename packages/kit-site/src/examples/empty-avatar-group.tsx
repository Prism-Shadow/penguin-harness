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

import { teammateList } from "../blocks/demo-data"

export default function EmptyAvatarGroup() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <div className="flex -space-x-2 *:data-[slot=avatar]:size-12 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background *:data-[slot=avatar]:grayscale">
            {teammateList.map((t) => (
              <Avatar key={t.email}>
                {t.avatar ? <AvatarImage src={`${import.meta.env.BASE_URL}${t.avatar}`} alt={t.name} /> : null}
                <AvatarFallback>{t.initials}</AvatarFallback>
              </Avatar>
            ))}
          </div>
        </EmptyMedia>
        <EmptyTitle>{`${teammateList.length} teammates not invited`}</EmptyTitle>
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
