import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export function AvatarWithBadge() {
  return (
    <Avatar>
      <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Chen" />
      <AvatarFallback>MC</AvatarFallback>
      <AvatarBadge className="bg-green-600 dark:bg-green-800" />
    </Avatar>
  )
}
