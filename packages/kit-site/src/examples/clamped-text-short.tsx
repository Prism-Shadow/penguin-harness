import { ClampedText, ClampedTextContent, ClampedTextTrigger } from "@prismshadow/penguin-kit"

export function ClampedTextShort() {
  return (
    <div className="flex max-w-sm flex-col gap-4 text-sm">
      <ClampedText lines={2}>
        <ClampedTextContent>Reviews pull requests and comments on bugs.</ClampedTextContent>
        <ClampedTextTrigger />
      </ClampedText>
      <ClampedText lines={1}>
        <ClampedTextContent className="text-muted-foreground">
          Last run 4 minutes ago on build-box-02 by mia@example.com, with Claude Sonnet 5.5, 14 tool calls and 2 approvals.
        </ClampedTextContent>
        <ClampedTextTrigger />
      </ClampedText>
    </div>
  )
}
