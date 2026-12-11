import {
  Avatar,
  AvatarFallback,
} from "@prismshadow/penguin-kit"
import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageGroup,
} from "@prismshadow/penguin-kit"

import { teammates } from "../blocks/demo-data"

export function MessageGroupDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-6 py-12">
      <MessageGroup>
        <Message>
          <MessageAvatar />
          <MessageContent>
            <Bubble variant="muted">
              <BubbleContent>Checked the lockfile.</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
        <Message>
          <MessageAvatar>
            <Avatar>
              <AvatarFallback>{teammates.mira.initials}</AvatarFallback>
            </Avatar>
          </MessageAvatar>
          <MessageContent>
            <Bubble variant="muted">
              <BubbleContent>
                <code className="font-mono">packages/web</code> and <code className="font-mono">packages/kit</code> pin different React versions.
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      </MessageGroup>
    </div>
  )
}
