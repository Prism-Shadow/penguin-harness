import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@prismshadow/penguin-kit"

export default function HoverCardDemo() {
  return (
    <HoverCard>
      <HoverCardTrigger render={<Button variant="link" className="underline" />}>
        @nextjs
      </HoverCardTrigger>
      <HoverCardContent className="flex w-64 flex-col gap-0.5">
        <div className="font-semibold">@nextjs</div>
        <div>The React Framework – created and maintained by @vercel.</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Joined December 2021
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
