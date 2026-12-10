import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@prismshadow/penguin-kit"

export function MessageHeaderFooterDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Message>
        <MessageContent>
          <MessageHeader>Leo Park</MessageHeader>
          <Bubble variant="muted">
            <BubbleContent>I already checked the logs.</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <Message align="end">
        <MessageContent>
          <Bubble>
            <BubbleContent>
              Report’s in #releases. Ping @mira if anything’s off.
            </BubbleContent>
          </Bubble>
          <MessageFooter>
            <div>Read yesterday</div>
          </MessageFooter>
        </MessageContent>
      </Message>
    </div>
  )
}
