# Mention

A name in a sentence that calls somebody: a colleague, an Agent, everyone.

Import from `@prismshadow/penguin-kit`: `Mention`, `mentionVariants`.

## Props

- **Mention** `variant?: "backdrop" | "default" | "you"`

## Usage

```tsx
import { Mention } from "@prismshadow/penguin-kit"
```

```tsx
<p>
  <Mention>@Ada</Mention> can you look at the invoice?
</p>
```

Write the `@` with the name. A mention sits on the line of the text around it, at that text’s size, also inside a [Bubble](bubble.md).

## A whole example

```tsx
import { Bubble, BubbleContent, Mention } from "@prismshadow/penguin-kit"

export default function MentionDemo() {
  return (
    <Bubble variant="muted">
      <BubbleContent>
        <Mention>@Ada</Mention> the September invoice is in. Can you check it with{" "}
        <Mention>@Finance</Mention> before Friday?
      </BubbleContent>
    </Bubble>
  )
}
```
