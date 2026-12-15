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

import { models, sessions } from "../blocks/demo-data"
import { brandMark } from "../site/brand-mark"

// The session's model, shown by its maker's mark.
const model = models[sessions.fixFlaky.model]

export function ChatHeaderDemo() {
  return (
    <div className="w-full max-w-xl overflow-hidden rounded-xl border">
      <ChatHeader>
        <Button variant="ghost" size="icon-sm" aria-label="Back to sessions">
          <ArrowLeftIcon />
        </Button>
        <Avatar size="sm">
          <AvatarFallback>{brandMark(model.provider, { className: "size-3.5" })}</AvatarFallback>
        </Avatar>
        <ChatHeaderContent>
          <ChatHeaderTitle>Fix flaky e2e in session list</ChatHeaderTitle>
          <ChatHeaderDescription>Claude Sonnet 5.5 · This machine</ChatHeaderDescription>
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
