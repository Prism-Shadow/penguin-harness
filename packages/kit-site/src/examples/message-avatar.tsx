import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@prismshadow/penguin-kit"
import {
  Bubble,
  BubbleContent,
  BubbleGroup,
} from "@prismshadow/penguin-kit"
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@prismshadow/penguin-kit"

import { baseUiBump, person } from "../blocks/demo-data"

export function MessageAvatarDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-6 py-12">
      <Message>
        <MessageAvatar>
          <Avatar>
            <AvatarFallback>A</AvatarFallback>
          </Avatar>
        </MessageAvatar>
        <MessageContent>
          <Bubble variant="muted">
            <BubbleContent>
              The build failed while installing dependencies.
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message align="end">
        <MessageAvatar>
          <Avatar>
            <AvatarImage src={`${import.meta.env.BASE_URL}${person.avatar}`} alt={person.name} />
            <AvatarFallback>{person.initials}</AvatarFallback>
          </Avatar>
        </MessageAvatar>
        <MessageContent>
          <Bubble>
            <BubbleContent>What’s the exact error?</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageAvatar>
          <Avatar>
            <AvatarFallback>A</AvatarFallback>
          </Avatar>
        </MessageAvatar>
        <MessageContent>
          <BubbleGroup>
            <Bubble variant="muted">
              <BubbleContent>
                This line in the log: <code className="font-mono">
                  {`ERR_PNPM_FETCH_404 @base-ui/react@${baseUiBump.missing}`}
                </code>
              </BubbleContent>
            </Bubble>
            <Bubble variant="muted">
              <BubbleContent>
                {`That version isn’t in the registry. I’ll pin it to ${baseUiBump.pinned} and rerun.`}
              </BubbleContent>
            </Bubble>
          </BubbleGroup>
        </MessageContent>
      </Message>
    </div>
  )
}
