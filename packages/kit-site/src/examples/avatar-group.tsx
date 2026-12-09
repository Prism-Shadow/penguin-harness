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
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Chen" />
        <AvatarFallback>MC</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage src={`${import.meta.env.BASE_URL}avatars/03.png`} alt="Leo Park" />
        <AvatarFallback>LP</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage
          src={`${import.meta.env.BASE_URL}avatars/10.png`}
          alt="Ana Ruiz"
        />
        <AvatarFallback>AR</AvatarFallback>
      </Avatar>
    </AvatarGroup>
  )
}
