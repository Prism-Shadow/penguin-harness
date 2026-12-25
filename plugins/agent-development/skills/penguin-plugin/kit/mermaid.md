# Mermaid

Draws a Mermaid diagram from its source, in the kit’s colors.

Import from `@prismshadow/penguin-kit`: `Mermaid`, `mermaidAhead`.

## Usage

```tsx
import { Mermaid } from "@prismshadow/penguin-kit"
```

```tsx
<Mermaid>{"flowchart LR\n  A --> B"}</Mermaid>
```

A diagram from a model can’t run scripts or add links; `click` directives are ignored.

## A whole example

```tsx
import { Mermaid } from "@prismshadow/penguin-kit"

const source = `flowchart LR
  A[Tool call] --> B{Policy}
  B -->|allow| C[Run]
  B -->|ask| D[Wait for approval]
  D -->|Allow once| C
  D -->|Deny| E[Skip]`

export function MermaidDemo() {
  return <Mermaid className="w-full max-w-xl">{source}</Mermaid>
}
```
