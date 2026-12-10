import { PlusIcon } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@prismshadow/penguin-kit"

import { person, teammates } from "../blocks/demo-data"

// Mia and the first two teammates.
const [leo, ana] = teammates

export function AvatarGroupCountIconExample() {
  return (
    <AvatarGroup className="grayscale">
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt={person.name} />
        <AvatarFallback>{person.initials}</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/03.png`} alt={leo.name} />
        <AvatarFallback>{leo.initials}</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage
          src={`${import.meta.env.BASE_URL}avatars/10.png`}
          alt={ana.name}
        />
        <AvatarFallback>{ana.initials}</AvatarFallback>
      </Avatar>
      <AvatarGroupCount>
        <PlusIcon />
      </AvatarGroupCount>
    </AvatarGroup>
  )
}
