import { Bubble, BubbleContent } from "@prismshadow/penguin-kit"

export function BubbleAlignmentDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble variant="muted">
        <BubbleContent>
          The upload test passed 20 times in a row.
        </BubbleContent>
      </Bubble>
      <Bubble align="end">
        <BubbleContent>Great. Open a PR for it.</BubbleContent>
      </Bubble>
    </div>
  )
}
