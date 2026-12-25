# Context

How full the model’s context window is, as a small ring that opens a breakdown.

Import from `@prismshadow/penguin-kit`: `Context`, `ContextTrigger`, `ContextRing`, `ContextContent`, `ContextContentHeader`, `ContextContentBody`, `ContextContentFooter`, `ContextItem`, `ContextInputUsage`, `ContextOutputUsage`, `ContextReasoningUsage`, `ContextCacheUsage`, `contextTone`, `useContextValue`, `CONTEXT_WARNING`, `CONTEXT_DANGER`.

## Props

- **Context** `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `modal?: "trap-focus" | boolean`, `triggerId?: string`, `defaultTriggerId?: string`, `usedTokens: number`, `maxTokens: number`, `usage?: ContextTokenUsage`, `modelId?: string`
- **ContextTrigger** `id?: string`, `payload?: unknown`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`
- **ContextContent** `initialFocus?`, `finalFocus?`, `align?: "center" | "end" | "start"`, `anchor?`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `animateSize?: boolean`, `variant?: "default" | "surface"`
- **ContextItem** `value: number`

## Usage

```tsx
import {
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentHeader,
  ContextInputUsage,
  ContextOutputUsage,
  ContextTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Context usedTokens={84_300} maxTokens={200_000} usage={{ inputTokens: 61_200, outputTokens: 14_900 }}>
  <ContextTrigger />
  <ContextContent>
    <ContextContentHeader />
    <ContextContentBody>
      <ContextInputUsage />
      <ContextOutputUsage />
    </ContextContentBody>
  </ContextContent>
</Context>
```

## Composition

```text
Context
├── ContextTrigger
│   └── ContextRing
└── ContextContent
    ├── ContextContentHeader
    ├── ContextContentBody
    │   ├── ContextInputUsage (and Output, Reasoning, Cache)
    │   └── ContextItem
    └── ContextContentFooter
```
