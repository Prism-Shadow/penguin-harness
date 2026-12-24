import { Bubble, BubbleContent, Mention } from "@prismshadow/penguin-kit"

export default function MentionDemo() {
  return (
    <Bubble variant="muted">
      <BubbleContent>
        <Mention>@Ada</Mention> the September invoice is in. Can you check it with{" "}
        <Mention>@Finance</Mention> before Friday?
      </BubbleContent>
    </Bubble>
  )
}
