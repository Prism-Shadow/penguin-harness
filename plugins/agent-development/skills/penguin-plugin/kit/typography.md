# Typography

Styles for headings, body text, lists, quotes, tables and code.

Import from `@prismshadow/penguin-kit`: `Typography`, `typographyVariants`, `Heading`, `headingVariants`, `Text`, `textVariants`, `InlineCode`.

## Props

- **Typography** `size?: "default" | "sm"`
- **Heading** `level?: 1 | 2 | 3 | 4 | 5 | 6`
- **Text** `variant?: "caption" | "default" | "large" | "lead" | "muted" | "small"`

## Components

```tsx
import {
  Heading,
  InlineCode,
  Text,
  Typography,
} from "@prismshadow/penguin-kit"
```

### Typography

`Typography` gives the plain HTML inside it the styles on this page. A class on a child still wins, and kit components keep their own look. [Markdown](markdown.md) renders into it.

Anything else that draws itself, such as a card in a reply, goes into an element with the class `not-prose`.

Use `size="sm"` for a chat message.

### Heading and Text

`Heading` renders an `h1` to `h6`. `Text` renders a `p`; its `variant` is `default`, `lead`, `large`, `small`, `muted` or `caption`. Both take `render` to use another element; a heading keeps its level for screen readers.

## A whole example

```tsx
import { Typography } from "@prismshadow/penguin-kit"

export function TypographyBlockquote() {
  return (
    <Typography>
      <blockquote>
        “I stopped approving commands I couldn’t read. Now every card shows
        me the command, and I say yes faster.”
      </blockquote>
    </Typography>
  )
}
```
