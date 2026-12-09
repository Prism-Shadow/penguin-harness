import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from "@prismshadow/penguin-kit"

export default function AvatarDemo() {
  return (
    <div className="flex flex-row flex-wrap items-center gap-6 md:gap-12">
      <Avatar>
        <AvatarImage
          src={`${import.meta.env.BASE_URL}avatars/02.png`}
          alt="Mia Chen"
          className="grayscale"
        />
        <AvatarFallback>MC</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarImage
          src={`${import.meta.env.BASE_URL}avatars/10.png`}
          alt="Ana Ruiz"
        />
        <AvatarFallback>AR</AvatarFallback>
        <AvatarBadge className="bg-green-600 dark:bg-green-800" />
      </Avatar>
      <AvatarGroup className="grayscale">
        <Avatar>
          <AvatarImage src={`${import.meta.env.BASE_URL}avatars/02.png`} alt="Mia Chen" />
          <AvatarFallback>MC</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarImage
            src={`${import.meta.env.BASE_URL}avatars/03.png`}
            alt="Leo Park"
          />
          <AvatarFallback>LP</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarImage
            src={`${import.meta.env.BASE_URL}avatars/10.png`}
            alt="Ana Ruiz"
          />
          <AvatarFallback>AR</AvatarFallback>
        </Avatar>
        <AvatarGroupCount>+3</AvatarGroupCount>
      </AvatarGroup>
    </div>
  )
}
