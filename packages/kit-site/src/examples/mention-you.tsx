import { Bubble, BubbleContent, Mention } from "@prismshadow/penguin-kit"

export default function MentionYou() {
  return (
    <Bubble variant="muted">
      <BubbleContent>
        <Mention variant="you">
          @Ada<span className="sr-only"> (you)</span>
        </Mention>{" "}
        and <Mention>@Ben</Mention>, the build is green again.
      </BubbleContent>
    </Bubble>
  )
}
