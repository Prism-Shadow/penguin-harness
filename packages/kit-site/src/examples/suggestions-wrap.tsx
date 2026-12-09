import { Suggestion, Suggestions } from "@prismshadow/penguin-kit"

const followUps = [
  "Why does the image step rerun?",
  "Show me the cache key",
  "Make it skip unchanged images",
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
