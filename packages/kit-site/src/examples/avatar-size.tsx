import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export function AvatarSizeExample() {
  return (
    <div className="flex flex-wrap items-center gap-2 grayscale">
      <Avatar size="sm">
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Chen" />
        <AvatarFallback>MC</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Chen" />
        <AvatarFallback>MC</AvatarFallback>
      </Avatar>
      <Avatar size="lg">
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Chen" />
        <AvatarFallback>MC</AvatarFallback>
      </Avatar>
    </div>
  )
}
