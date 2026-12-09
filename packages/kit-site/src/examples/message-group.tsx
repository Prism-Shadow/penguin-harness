import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageGroup,
} from "@prismshadow/penguin-kit"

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
              <AvatarImage src="/avatars/02.png" alt="Mira Chen" />
              <AvatarFallback>MC</AvatarFallback>
            </Avatar>
          </MessageAvatar>
          <MessageContent>
            <Bubble variant="muted">
              <BubbleContent>
                Two packages pin different React versions.
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      </MessageGroup>
    </div>
  )
}
