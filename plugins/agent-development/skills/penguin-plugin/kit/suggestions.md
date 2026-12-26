# Suggestions

A row of prompts the person can send with one press.

Import from `@prismshadow/penguin-kit`: `Suggestions`, `Suggestion`.

## Props

- **Suggestion** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `suggestion: string`, `onClick?: (suggestion: string) => void`

## Usage

```tsx
import { Suggestion, Suggestions } from "@prismshadow/penguin-kit"
```

```tsx
<Suggestions>
  <Suggestion suggestion="Fix the flaky upload test" onClick={(text) => console.log(text)} />
  <Suggestion suggestion="Bump Vite and fix the build" onClick={(text) => console.log(text)} />
</Suggestions>
```

## A whole example

```tsx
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
```
