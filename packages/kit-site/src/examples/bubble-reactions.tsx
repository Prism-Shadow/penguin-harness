import {
  Bubble,
  BubbleContent,
  BubbleReactions,
} from "@prismshadow/penguin-kit"

export function BubbleReactionsDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-12 py-12">
      <Bubble variant="muted" align="end">
        <BubbleContent>Add tests for the retry logic.</BubbleContent>
        <BubbleReactions
          align="start"
          role="img"
          aria-label="Reaction: eyes"
        >
          <span>👀</span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="muted">
        <BubbleContent>
          Added 6 tests for the retry logic. All 142 tests pass.
        </BubbleContent>
        <BubbleReactions
          role="img"
          aria-label="Reactions: thumbs up, rocket, and 2 more"
        >
          <span>👍</span>
          <span>🚀</span>
          <span>+2</span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="default" align="end">
        <BubbleContent>Merge it.</BubbleContent>
        <BubbleReactions
          side="top"
          align="start"
          role="img"
          aria-label="Reactions: party popper, clapping hands"
        >
          <span>🎉</span>
          <span>👏</span>
        </BubbleReactions>
      </Bubble>
    </div>
  )
}
