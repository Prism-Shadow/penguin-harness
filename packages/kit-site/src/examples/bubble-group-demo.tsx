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
          <BubbleContent>Why is the dock blank on Linux?</BubbleContent>
        </Bubble>
        <Bubble align="end">
          <BubbleContent>It shows fine on macOS.</BubbleContent>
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
          I’ll start the app on Linux and check what the dock
          renders.
        </BubbleContent>
      </Bubble>
    </div>
  )
}
