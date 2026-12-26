import {
  Bubble,
  BubbleContent,
  BubbleReactions,
} from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

export function BubbleReactionsDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-12 py-12">
      <Bubble variant="muted" align="end">
        <BubbleContent>Add tests for the new Field.</BubbleContent>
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
          <code className="font-mono">field.test.tsx</code>
          {` has the new tests. ${testRun.passed} tests pass, ${testRun.skipped} skipped.`}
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
