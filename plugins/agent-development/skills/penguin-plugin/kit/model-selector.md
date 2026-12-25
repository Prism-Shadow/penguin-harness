# Model Selector

A trigger showing the chosen model and a searchable list of models grouped by provider.

Import from `@prismshadow/penguin-kit`: `ModelSelector`, `ModelSelectorTrigger`, `ModelSelectorContent`, `ModelSelectorDialog`, `ModelSelectorInput`, `ModelSelectorList`, `ModelSelectorEmpty`, `ModelSelectorGroup`, `ModelSelectorSeparator`, `ModelSelectorItem`, `ModelSelectorShortcut`, `ModelSelectorLogo`, `ModelSelectorLogoGroup`, `ModelSelectorName`, `ModelSelectorItemId`, `ModelSelectorBadges`.

## Props

- **ModelSelector** `modal?: "trap-focus" | boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `triggerId?: string`, `defaultTriggerId?: string`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`
- **ModelSelectorTrigger** `id?: string`, `payload?: unknown`, `openOnHover?: boolean`, `delay?: number`, `closeDelay?: number`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`
- **ModelSelectorContent** `anchor?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `initialFocus?`, `finalFocus?`, `animateSize?: boolean`, `title?: string`, `commandProps?`
- **ModelSelectorDialog** `title?: string`, `variant?: "default" | "search"`, `modal?: "trap-focus" | boolean`, `disablePointerDismissal?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `triggerId?: string`, `defaultTriggerId?: string`, `description?: string`, `showCloseButton?: boolean`, `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`
- **ModelSelectorItem** `indicator?: boolean`
- **ModelSelectorLogo** `provider: string`, `src?: string`, `mark?: ModelSelectorLogoMark`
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
