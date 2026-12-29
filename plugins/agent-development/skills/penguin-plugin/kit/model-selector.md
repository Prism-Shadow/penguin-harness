# Model Selector

A trigger showing the chosen model and a searchable list of models grouped by provider.

Import from `@prismshadow/penguin-kit`: `ModelSelector`, `ModelSelectorTrigger`, `ModelSelectorContent`, `ModelSelectorDialog`, `ModelSelectorInput`, `ModelSelectorList`, `ModelSelectorEmpty`, `ModelSelectorGroup`, `ModelSelectorSeparator`, `ModelSelectorItem`, `ModelSelectorShortcut`, `ModelSelectorLogo`, `ModelSelectorLogoGroup`, `ModelSelectorName`, `ModelSelectorItemId`, `ModelSelectorBadges`.

## Props

- **ModelSelector** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `modal?: "trap-focus" | boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **ModelSelectorTrigger** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `caret?: boolean`, `payload?: unknown`, `id?: string`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`
- **ModelSelectorContent** `title?: string`, `commandProps?`, `animateSize?: boolean`, `variant?: "default" | "surface"`, `anchor?`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `initialFocus?`, `finalFocus?`
- **ModelSelectorDialog** `title?: string`, `description?: string`, `showCloseButton?: boolean`, `variant?: "default" | "search"`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `modal?: "trap-focus" | boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `disablePointerDismissal?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **ModelSelectorItem** `indicator?: boolean`
- **ModelSelectorLogo** `provider: string`, `src?: string`, `mark?: ModelSelectorLogoMark`, `variant?: "default" | "ink" | "plain" | "tile"`
- **ModelSelectorName** `wrap?: boolean`

## Usage

```tsx
import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorLogo,
  ModelSelectorName,
  ModelSelectorTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<ModelSelector defaultValue="claude-opus-5-5">
  <ModelSelectorTrigger>
    <ModelSelectorLogo provider="Anthropic" />
    <ModelSelectorName>Claude Opus 5.5</ModelSelectorName>
  </ModelSelectorTrigger>
  <ModelSelectorContent>
    <ModelSelectorInput />
    <ModelSelectorList>
      <ModelSelectorEmpty />
      <ModelSelectorGroup heading="Anthropic">
        <ModelSelectorItem value="claude-opus-5-5">
          <ModelSelectorLogo provider="Anthropic" />
          <ModelSelectorName>Claude Opus 5.5</ModelSelectorName>
        </ModelSelectorItem>
      </ModelSelectorGroup>
    </ModelSelectorList>
  </ModelSelectorContent>
</ModelSelector>
```

## Composition

```text
ModelSelector
├── ModelSelectorTrigger
│   ├── ModelSelectorLogo
│   └── ModelSelectorName
└── ModelSelectorContent (or ModelSelectorDialog, with no trigger)
    ├── ModelSelectorInput
    └── ModelSelectorList
        ├── ModelSelectorEmpty
        ├── ModelSelectorGroup
        │   └── ModelSelectorItem
        │       ├── ModelSelectorLogo
        │       ├── ModelSelectorName
        │       └── ModelSelectorShortcut
        └── ModelSelectorSeparator
```

## A whole example

```tsx
import { ModelSelectorLogo } from "@prismshadow/penguin-kit"

const mark = { path: "M12 2 2 22h20Z" }

export function ModelSelectorLogoDemo() {
  return (
    <div className="flex items-center gap-6 text-sm">
      <span className="flex items-center gap-2">
        <ModelSelectorLogo provider="Vertex" mark={mark} />
        In a trigger
      </span>
      <span className="flex items-center gap-2">
        <ModelSelectorLogo provider="Vertex" variant="tile" mark={mark} />
        In a list
      </span>
      <span className="flex items-center gap-1">
        <ModelSelectorLogo provider="Vertex" variant="ink" mark={mark} />
        In a sentence
      </span>
    </div>
  )
}
```
