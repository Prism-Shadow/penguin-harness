import { ClampedText } from "@prismshadow/penguin-kit"

const error =
  "Request failed with status 429: rate limit reached for requests on model claude-sonnet in organization org-7f3a9c2b. Limit: 50 requests per minute. Please try again in 20 seconds, or contact support to raise your limit: https://example.com/settings/limits?organization=org-7f3a9c2b8e1d4f60"

export function TypographyClampedText() {
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-1 text-sm text-muted-foreground">
      <ClampedText lines={2}>{error}</ClampedText>
    </div>
  )
}
