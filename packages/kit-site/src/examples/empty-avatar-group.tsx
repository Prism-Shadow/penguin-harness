import { PlusIcon } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarImage,
  Button,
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
          <AvatarGroup>
            {teammateList.map((t) => (
              <Avatar key={t.email} size="lg">
                {t.avatar ? <AvatarImage src={`${import.meta.env.BASE_URL}${t.avatar}`} alt={t.name} /> : null}
                <AvatarFallback />
              </Avatar>
            ))}
          </AvatarGroup>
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
