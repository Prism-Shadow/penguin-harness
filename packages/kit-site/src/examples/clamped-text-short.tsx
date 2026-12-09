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
          Last run on gpu-runner-eu-central-1 by bartholomew.fitzgerald@northwind.example.com, 4 minutes ago.
        </ClampedTextContent>
        <ClampedTextTrigger />
      </ClampedText>
    </div>
  )
}
