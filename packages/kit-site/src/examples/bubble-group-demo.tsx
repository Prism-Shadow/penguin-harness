import {
  Bubble,
  BubbleContent,
  BubbleGroup,
  BubbleReactions,
} from "@prismshadow/penguin-kit"

export function BubbleGroupDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble variant="muted">
        <BubbleContent>What should I look at?</BubbleContent>
      </Bubble>
      <BubbleGroup>
        <Bubble align="end">
          <BubbleContent>The docs landing page is blank in Safari.</BubbleContent>
        </Bubble>
        <Bubble align="end">
          <BubbleContent>It worked before yesterday’s deploy.</BubbleContent>
        </Bubble>
        <Bubble align="end">
          <BubbleContent>Find the bug and fix it.</BubbleContent>
          <BubbleReactions aria-label="Reactions: eyes" align="start">
            <span>👀</span>
          </BubbleReactions>
        </Bubble>
      </BubbleGroup>
      <Bubble variant="muted">
        <BubbleContent>
          I’ll compare the two deploys and load the landing page in
          Safari.
        </BubbleContent>
      </Bubble>
    </div>
  )
}
