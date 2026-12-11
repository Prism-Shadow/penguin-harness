import { Suggestion, Suggestions } from "@prismshadow/penguin-kit"

// The sessions' own prompts, newest first.
const suggestions = [
  "Fix the flaky upload test",
  "Bump Vite and fix the build",
  "Fix flaky e2e in session list",
  "Migrate settings forms to Field",
  "Draft release notes for 0.3",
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
