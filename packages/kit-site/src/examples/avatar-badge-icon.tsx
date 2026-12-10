import { PlusIcon } from "lucide-react"

import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

import { teammates } from "../blocks/demo-data"

const priya = teammates[2]

export function AvatarBadgeIconExample() {
  return (
    <Avatar className="grayscale">
      <AvatarImage src={`${import.meta.env.BASE_URL}avatars/03.png`} alt={priya.name} />
      <AvatarFallback>{priya.initials}</AvatarFallback>
      <AvatarBadge>
        <PlusIcon />
      </AvatarBadge>
    </Avatar>
  )
}
