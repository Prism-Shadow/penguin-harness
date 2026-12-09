import { Bubble, BubbleContent, BubbleReactions } from "@prismshadow/penguin-kit"

export function BubbleVariantsDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-12 py-12">
      <Bubble align="end">
        <BubbleContent>Run the test suite again.</BubbleContent>
      </Bubble>
      <Bubble variant="secondary">
        <BubbleContent>Running 142 tests on build-box-02.</BubbleContent>
      </Bubble>
      <Bubble variant="muted">
        <BubbleContent>All 142 tests pass.</BubbleContent>
        <BubbleReactions role="img" aria-label="Reaction: thumbs up">
          <span>👍</span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="tinted" align="end">
        <BubbleContent>Show the diff</BubbleContent>
      </Bubble>
      <Bubble variant="outline">
        <BubbleContent>3 files changed, 24 lines added.</BubbleContent>
      </Bubble>
      <Bubble variant="destructive">
        <BubbleContent>The test run failed: exit code 1</BubbleContent>
      </Bubble>
      <Bubble variant="ghost">
        <BubbleContent className="space-y-3">
          <p>
            The test failed because{" "}
            <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">
              upload.spec.ts
            </code>{" "}
            clicks <strong>Upload</strong> before the input is attached.
          </p>
          <p>
            I added a wait for{" "}
            <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">
              input[type=file]
            </code>{" "}
            before the click.
          </p>
        </BubbleContent>
      </Bubble>
    </div>
  )
}
