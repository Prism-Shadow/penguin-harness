import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export default function AvatarDemo() {
  return (
    <Avatar>
      <AvatarImage
        src={`${import.meta.env.BASE_URL}avatars/02.png`}
        alt="@shadcn"
        className="grayscale"
      />
      <AvatarFallback>CN</AvatarFallback>
    </Avatar>
  )
}
