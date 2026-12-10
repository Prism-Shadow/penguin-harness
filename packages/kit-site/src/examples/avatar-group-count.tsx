import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@prismshadow/penguin-kit"

import { person, teammateList } from "../blocks/demo-data"

// Mia and the first two teammates; the count is the rest of the team.
const [first, second] = teammateList
const rest = teammateList.length - 2

export function AvatarGroupCountExample() {
  return (
    <AvatarGroup className="grayscale">
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt={person.name} />
        <AvatarFallback>{person.initials}</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/03.png`} alt={first.name} />
        <AvatarFallback>{first.initials}</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage
          src={`${import.meta.env.BASE_URL}avatars/10.png`}
          alt={second.name}
        />
        <AvatarFallback>{second.initials}</AvatarFallback>
      </Avatar>
      <AvatarGroupCount>{`+${rest}`}</AvatarGroupCount>
    </AvatarGroup>
  )
}
