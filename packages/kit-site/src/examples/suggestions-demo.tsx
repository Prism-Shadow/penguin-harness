import { Suggestion, Suggestions } from "@prismshadow/penguin-kit"

const suggestions = [
  "Add a dark mode toggle",
  "Fix the failing build",
  "Write tests for the form",
  "Upgrade to Next.js 16",
  "Add a loading state",
  "Find unused dependencies",
]

export function SuggestionsDemo() {
  return (
    <Suggestions className="w-full max-w-lg">
      {suggestions.map((suggestion) => (
        <Suggestion key={suggestion} suggestion={suggestion} />
      ))}
    </Suggestions>
  )
}
