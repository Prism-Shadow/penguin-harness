# Link

A text link, inline in a sentence or standing on its own.

Import from `@prismshadow/penguin-kit`: `Link`, `linkVariants`.

## Props

- **Link** `variant?: "inline" | "standalone"`, `tone?: "default" | "destructive"`, `external?: boolean`

## Usage

```tsx
import { Link } from "@prismshadow/penguin-kit"
```

```tsx
<Link href="/docs">Read the docs</Link>
```

Use the default `inline` variant in a sentence; it is always underlined. Use `variant="standalone"` for a link on its own, such as “Manage keys” in a header; it is underlined on hover.

`external` opens the link in a new tab and adds an arrow after the text.

## A whole example

```tsx
import { Link } from "@prismshadow/penguin-kit"

export default function LinkDemo() {
  return (
    <p className="max-w-sm text-sm leading-relaxed">
      Agents follow the rules in your project’s{" "}
      <Link href="#agents">
        <code className="font-mono">AGENTS.md</code>
      </Link>
      {". Read the "}
      <Link href="https://docs.anthropic.com" external>
        model docs
      </Link>
      {" for the limits of each model."}
    </p>
  )
}
```
