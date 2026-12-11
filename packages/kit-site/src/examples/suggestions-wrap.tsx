import { Suggestion, Suggestions } from "@prismshadow/penguin-kit"

// Follow-ups after the flaky-e2e session found the failing test.
const followUps = [
  "Why does the test time out?",
  "Show me the failing test",
  "Run it again",
]

export function SuggestionsWrap() {
  return (
    <Suggestions className="max-w-sm flex-wrap">
      {followUps.map((followUp) => (
        <Suggestion key={followUp} suggestion={followUp} variant="ghost" className="text-muted-foreground" />
      ))}
    </Suggestions>
  )
}
