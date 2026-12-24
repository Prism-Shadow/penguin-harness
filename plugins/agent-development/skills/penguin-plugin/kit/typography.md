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

`Typography` applies the styles on this page to the plain HTML inside it. A class on a child still wins, and kit components keep their own look. [Markdown](markdown.md) renders into it.

Use `size="sm"` for a chat message.

### Heading and Text

`Heading` renders an `h1` to `h6`. `Text` renders a `p`; its `variant` is `default`, `lead`, `large`, `small`, `muted` or `caption`. Both take `render` to use another element; a heading keeps its level for screen readers.

## A whole example

```tsx
import { Typography } from "@prismshadow/penguin-kit"

export function TypographyProse() {
  return (
    <Typography className="w-full max-w-xl">
      <h2>Getting started</h2>
      <p>
        Install the CLI, then run <code>penguin init</code> in your project. It writes{" "}
        <a href="#config">
          <code>.penguin/settings.json</code>
        </a>{" "}
        and asks which tools the agent may use without asking.
      </p>
      <ul>
        <li>Reading files is allowed by default.</li>
        <li>Running commands asks once per session; pushing to main always asks.</li>
      </ul>
      <blockquote>Sessions that are already running keep their old policy.</blockquote>
    </Typography>
  )
}
```
