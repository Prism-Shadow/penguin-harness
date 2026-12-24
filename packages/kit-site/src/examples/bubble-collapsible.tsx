import {
  Bubble,
  BubbleContent,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
} from "@prismshadow/penguin-kit"

import { sessions, uploadStory } from "../blocks/demo-data"

// The upload story: the check's runs, on this machine (sessions.uploadTest.machine), and the files it changed.
const { runs } = uploadStory.check
const changed = sessions.uploadTest.files!.length

const text = `The upload test fails because it clicks Upload before the file input is attached. On a slow machine the input mounts after the button.

I added a wait for the input and ran the test ${runs} times on this machine. All ${runs} runs passed.

The change touches ${changed} files, all test code: the spec, its fixtures and the Playwright config. The app itself doesn’t change.`

export function BubbleCollapsible() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble align="end">
        <BubbleContent>Why does the upload test fail?</BubbleContent>
      </Bubble>

      <Bubble variant="muted">
        <BubbleContent>
          {/* Cut by lines, not characters: every language folds to the same three lines. */}
          <ClampedText lines={3}>
            <ClampedTextContent className="flex flex-col gap-2">
              {text.split("\n\n").map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </ClampedTextContent>
            <ClampedTextTrigger />
          </ClampedText>
        </BubbleContent>
      </Bubble>
    </div>
  )
}
