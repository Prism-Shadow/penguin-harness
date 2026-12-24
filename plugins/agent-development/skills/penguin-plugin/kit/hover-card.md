# Hover Card

Preview what a link points to when the pointer rests on it.

Import from `@prismshadow/penguin-kit`: `HoverCard`, `HoverCardTrigger`, `HoverCardContent`.

## Props

- **HoverCard** `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `triggerId?: string`, `defaultTriggerId?: string`
- **HoverCardTrigger** `payload?: unknown`, `delay?: number`, `closeDelay?: number`
- **HoverCardContent** `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`

## Usage

```tsx
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<HoverCard>
  <HoverCardTrigger>@penguin-kit</HoverCardTrigger>
  <HoverCardContent>
    The component library behind PenguinHarness.
  </HoverCardContent>
</HoverCard>
```

## Composition

Use the following composition to build a `HoverCard`:

```text
HoverCard
├── HoverCardTrigger
└── HoverCardContent
```
