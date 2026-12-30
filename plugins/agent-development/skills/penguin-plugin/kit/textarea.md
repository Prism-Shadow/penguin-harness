# Textarea

Multi-line text input, such as a prompt or a commit message.

Import from `@prismshadow/penguin-kit`: `Textarea`.

## Props

- **Textarea** `variant?: "code" | "default"`, `size?: "default" | "sm"`

## Usage

```tsx
import { Textarea } from "@prismshadow/penguin-kit"
```

```tsx
<Textarea />
```

## Code

Use `variant="code"` for a prompt, a rule file or JSON: small text, every letter as wide. This differs from shadcn/ui.

```tsx
<Textarea variant="code" aria-label="Allowed commands" />
```

## Small

Use `size="sm"` in the cell of a table: small text, as high as one line until there is more. This differs from shadcn/ui.

## A whole example

```tsx
import { Textarea } from "@prismshadow/penguin-kit"

export default function TextareaCode() {
  return (
    <Textarea
      variant="code"
      aria-label="Allowed commands"
      defaultValue={`{\n  "allow": ["git status", "pnpm test"]\n}`}
    />
  )
}
```
