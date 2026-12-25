# Fold

A quiet toggle that shows or hides secondary content under a chevron.

Import from `@prismshadow/penguin-kit`: `Fold`, `FoldTrigger`, `FoldContent`.

## Props

- **Fold** `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `disabled?: boolean`
- **FoldTrigger** `size?: "default" | "sm" | "xs"`
- **FoldContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`

## Usage

```tsx
import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit"
```

```tsx
<Fold>
  <FoldTrigger>Licenses</FoldTrigger>
  <FoldContent>…</FoldContent>
</Fold>
```

## Composition

```text
Fold
├── FoldTrigger
└── FoldContent
```

It is a [Collapsible](collapsible.md) whose trigger is a ghost button with a turning chevron, lined up with the text above it. The trigger takes no fill when hovered or open; its text darkens instead, so nothing sticks out past the text column.

## A whole example

```tsx
import { Fold, FoldContent, FoldTrigger } from "@prismshadow/penguin-kit"

const licenses = [
  { name: "React", license: "MIT" },
  { name: "Base UI", license: "MIT" },
  { name: "Lucide", license: "ISC" },
  { name: "Geist", license: "OFL-1.1" },
]

export default function FoldDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-2 text-sm">
      <p className="text-muted-foreground">© 2026 PenguinHarness contributors</p>
      <Fold>
        <FoldTrigger>Licenses</FoldTrigger>
        <FoldContent>
          <ul className="flex flex-col gap-1 pt-1">
            {licenses.map((item) => (
              <li key={item.name} className="flex justify-between gap-4">
                <span>{item.name}</span>
                <span className="text-muted-foreground">{item.license}</span>
              </li>
            ))}
          </ul>
        </FoldContent>
      </Fold>
    </div>
  )
}
```
