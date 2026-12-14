import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export function AvatarWithBadge() {
  return (
    <Avatar>
      <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Lin" />
      <AvatarFallback />
      <AvatarBadge className="bg-success" />
    </Avatar>
  )
}
