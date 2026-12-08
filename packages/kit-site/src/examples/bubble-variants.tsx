import { Bubble, BubbleContent, BubbleReactions } from "@prismshadow/penguin-kit"

export function BubbleVariantsDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-12 py-12">
      <Bubble>
        <BubbleContent>This is the default bubble.</BubbleContent>
      </Bubble>
      <Bubble variant="secondary" align="end">
        <BubbleContent>This is the secondary variant.</BubbleContent>
      </Bubble>
      <Bubble variant="muted">
        <BubbleContent>
          This one is muted. It uses a lower emphasis fill for the bubble.
        </BubbleContent>
        <BubbleReactions role="img" aria-label="Reaction: thumbs up">
          <span>👍</span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="tinted" align="end">
        <BubbleContent>
          This one is tinted. The tint is a softer color derived from the
          primary color.
        </BubbleContent>
      </Bubble>
      <Bubble variant="outline">
        <BubbleContent>We can also use an outlined variant.</BubbleContent>
      </Bubble>
      <Bubble variant="destructive" align="end">
        <BubbleContent>Or a destructive variant with a reaction.</BubbleContent>
        <BubbleReactions role="img" aria-label="Reaction: fire">
          <span>🔥</span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="ghost">
        <BubbleContent className="space-y-3">
          <p>
            Ghost bubbles work for assistant text, <strong>formatted</strong>{" "}
            replies and other content that should not be framed.
          </p>
          <p>
            They suit assistant messages that take the full width of the
            container. Inline{" "}
            <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">
              code
            </code>{" "}
            renders in them too.
          </p>
        </BubbleContent>
      </Bubble>
    </div>
  )
}
