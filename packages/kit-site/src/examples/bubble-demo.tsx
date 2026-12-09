import {
  Bubble,
  BubbleContent,
  BubbleGroup,
  BubbleReactions,
} from "@prismshadow/penguin-kit"

export function BubbleDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble align="end">
        <BubbleContent>
          The upload test fails about one run in five.
        </BubbleContent>
      </Bubble>
      <BubbleGroup>
        <Bubble variant="muted">
          <BubbleContent>
            It clicks Upload before the file input is attached.
          </BubbleContent>
        </Bubble>
        <Bubble variant="muted">
          <BubbleContent>
            I added a wait for the input. It passed 20 runs in a row.
          </BubbleContent>
          <BubbleReactions role="img" aria-label="Reaction: thumbs up">
            <span>👍</span>
          </BubbleReactions>
        </Bubble>
      </BubbleGroup>
      <Bubble align="end">
        <BubbleContent>Nice. Open a PR.</BubbleContent>
      </Bubble>
      <Bubble variant="muted">
        <BubbleContent>
          Opened #412: Wait for the file input before upload.
        </BubbleContent>
        <BubbleReactions
          role="img"
          aria-label="Reactions: thumbs up, rocket, eyes, and 2 more"
        >
          <span>👍</span>
          <span>🚀</span>
          <span>👀</span>
          <span>+2</span>
        </BubbleReactions>
      </Bubble>
    </div>
  )
}
