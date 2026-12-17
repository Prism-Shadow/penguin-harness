import { Bubble, BubbleContent, BubbleReactions, useKitLocale } from "@prismshadow/penguin-kit"

import { sessionChanges, sessions, testRun, uploadStory } from "../blocks/demo-data"

// The upload story, on this machine (sessions.uploadTest.machine): its spec and its changes, 3 files +21.
const spec = uploadStory.spec.split("/").pop()!
const changes = sessionChanges(sessions.uploadTest)

export function BubbleVariantsDemo() {
  const locale = useKitLocale()
  return (
    <div className="flex w-full max-w-sm flex-col gap-12 py-12">
      <Bubble align="end">
        <BubbleContent>Run the test suite again.</BubbleContent>
      </Bubble>
      <Bubble variant="secondary">
        <BubbleContent>
          <span className="whitespace-nowrap">This machine</span> is running the test suite.
        </BubbleContent>
      </Bubble>
      <Bubble variant="muted">
        <BubbleContent>{`${testRun.passed} tests pass, ${testRun.skipped} skipped.`}</BubbleContent>
        <BubbleReactions role="img" aria-label="Reaction: thumbs up">
          <span>👍</span>
        </BubbleReactions>
      </Bubble>
      <Bubble variant="tinted" align="end">
        <BubbleContent>Show the diff</BubbleContent>
      </Bubble>
      <Bubble variant="outline">
        <BubbleContent>{`${changes.files} files changed, ${changes.added} lines added.`}</BubbleContent>
      </Bubble>
      <Bubble variant="destructive">
        <BubbleContent>The test run failed: exit code 1</BubbleContent>
      </Bubble>
      <Bubble variant="ghost">
        <BubbleContent className="space-y-3">
          {locale === "zh" ? (
            <p>
              测试失败是因为{" "}
              <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">{spec}</code>{" "}
              在输入框挂载前就点了<strong>上传</strong>。
            </p>
          ) : (
            <p>
              The test failed because{" "}
              <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">{spec}</code>{" "}
              clicks <strong>Upload</strong> before the input is attached.
            </p>
          )}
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
