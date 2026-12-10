import { PlusIcon } from "lucide-react"

import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

import { teammateList } from "../blocks/demo-data"

const teammate = teammateList[2]

export function AvatarBadgeIconExample() {
  return (
    <Avatar className="grayscale">
      <AvatarImage src={`${import.meta.env.BASE_URL}avatars/03.png`} alt={teammate.name} />
      <AvatarFallback>{teammate.initials}</AvatarFallback>
      <AvatarBadge>
        <PlusIcon />
      </AvatarBadge>
    </Avatar>
  )
}
