import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export function AvatarGroupExample() {
  return (
    <AvatarGroup className="grayscale">
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="@shadcn" />
        <AvatarFallback>CN</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/03.png`} alt="@maxleiter" />
        <AvatarFallback>LR</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage
          src={`${import.meta.env.BASE_URL}avatars/10.png`}
          alt="@evilrabbit"
        />
        <AvatarFallback>ER</AvatarFallback>
      </Avatar>
    </AvatarGroup>
  )
}
