import { Avatar, AvatarFallback } from "@prismshadow/penguin-kit"

export function AvatarFallbackDemo() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Avatar size="sm">
          <AvatarFallback />
        </Avatar>
        <Avatar>
          <AvatarFallback />
        </Avatar>
        <Avatar size="lg">
          <AvatarFallback />
        </Avatar>
      </div>
      <div className="flex items-center gap-3">
        <Avatar size="sm">
          <AvatarFallback kind="group" />
        </Avatar>
        <Avatar>
          <AvatarFallback kind="group" />
        </Avatar>
        <Avatar size="lg">
          <AvatarFallback kind="group" />
        </Avatar>
      </div>
    </div>
  )
}
