# Reasoning

The model’s thinking, streamed with a clock, then folded to “Thought” and its duration.

Import from `@prismshadow/penguin-kit`: `Reasoning`, `ReasoningTrigger`, `ReasoningContent`, `useReasoning`.

## Props

- **Reasoning** `disabled?: boolean`, `variant?: "default" | "group"`, `sticky?: boolean`, `isStreaming?: boolean`, `duration?: number`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`
- **ReasoningTrigger** `matched?: boolean`
- **ReasoningContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`

## Usage

```tsx
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Reasoning isStreaming>
  <ReasoningTrigger />
  <ReasoningContent>The test clicks Upload before the file input mounts.</ReasoningContent>
</Reasoning>
```

## Composition

```text
Reasoning
├── ReasoningTrigger
└── ReasoningContent
```
