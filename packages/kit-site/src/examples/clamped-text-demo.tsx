import { ClampedText, ClampedTextContent, ClampedTextTrigger } from "@prismshadow/penguin-kit"

export function ClampedTextDemo() {
  return (
    <ClampedText lines={3} className="max-w-sm text-sm">
      <ClampedTextContent render={<p />}>
        This agent reviews pull requests in the repositories you choose. It reads the diff and the
        files around it, runs the tests the change touches, and leaves comments where it finds a
        bug, a missing test or a broken rule from your CLAUDE.md. It never approves or merges: it
        only comments, and it says how sure it is about each finding.
      </ClampedTextContent>
      <ClampedTextTrigger />
    </ClampedText>
  )
}
