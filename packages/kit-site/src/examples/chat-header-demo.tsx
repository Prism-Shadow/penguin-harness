import { ArrowLeftIcon, EllipsisIcon, ShareIcon } from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  Button,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderDescription,
  ChatHeaderTitle,
} from "@prismshadow/penguin-kit"

export function ChatHeaderDemo() {
  return (
    <div className="w-full max-w-xl overflow-hidden rounded-xl border">
      <ChatHeader>
        <Button variant="ghost" size="icon-sm" aria-label="Back to sessions">
          <ArrowLeftIcon />
        </Button>
        <Avatar size="sm">
          <AvatarFallback>FE</AvatarFallback>
        </Avatar>
        <ChatHeaderContent>
          <ChatHeaderTitle>Fix flaky e2e in session list</ChatHeaderTitle>
          <ChatHeaderDescription>Claude Opus 5.5 · build-box-02</ChatHeaderDescription>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <Button variant="ghost" size="icon-sm" aria-label="Share">
            <ShareIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="More">
            <EllipsisIcon />
          </Button>
        </ChatHeaderActions>
      </ChatHeader>
      <div className="text-muted-foreground flex h-32 items-center justify-center text-sm">Conversation</div>
    </div>
  )
}
