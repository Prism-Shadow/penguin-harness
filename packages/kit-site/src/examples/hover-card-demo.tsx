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
        @penguin-kit
      </HoverCardTrigger>
      <HoverCardContent className="flex w-64 flex-col gap-0.5">
        <div className="font-semibold">@penguin-kit</div>
        <div>The component library behind PenguinHarness.</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Joined December 2021
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
