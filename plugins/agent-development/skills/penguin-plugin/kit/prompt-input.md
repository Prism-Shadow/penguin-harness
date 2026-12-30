# Prompt Input

A message field with attachments and a toolbar, whose send button turns into stop.

Import from `@prismshadow/penguin-kit`: `PromptInput`, `PromptInputCover`, `PromptInputDock`, `PromptInputDetails`, `PromptInputDetailsHint`, `PromptInputExpand`, `PromptInputHeader`, `PromptInputBody`, `PromptInputTextarea`, `PromptInputFooter`, `PromptInputTools`, `PromptInputButton`, `PromptInputSubmit`, `PromptInputAttachments`, `PromptInputAttachment`, `PromptInputActionMenu`, `PromptInputActionMenuTrigger`, `PromptInputActionMenuContent`, `PromptInputActionMenuItem`, `PromptInputActionAddAttachments`, `PromptInputSelect`, `PromptInputSelectTrigger`, `PromptInputSelectContent`, `PromptInputSelectItem`, `PromptInputSelectValue`, `PromptInputSpeechButton`, `PromptInputMicrophoneMeter`, `usePromptInput`.

## Props

- **PromptInput** `variant?: "filled" | "raised"`, `inline?: boolean`, `expanded?: boolean`, `defaultExpanded?: boolean`, `onExpandedChange?: (expanded: boolean) => void`, `globalDrop?: boolean`, `defaultFiles?: File[]`, `defaultHasText?: boolean`, `onSubmit?: (message: PromptInputMessage) => boolean | void | Promise<boolean | void>`, `accept?: string`, `multiple?: boolean`, `maxFiles?: number`, `onFilesRejected?: (files: File[]) => void`
- **PromptInputCover** `cover?`, `returnFocus?: () => HTMLElement | null | undefined`
- **PromptInputDetailsHint** `anchor?`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `collisionAvoidance?: SideFlipMode | SideShiftMode`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`
- **PromptInputExpand** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `focusableWhenDisabled?: boolean`
- **PromptInputTextarea** `hints?: readonly string[]`, `sends?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean`
- **PromptInputButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `focusableWhenDisabled?: boolean`
- **PromptInputSubmit** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `status?: "error" | "ready" | "streaming" | "submitted"`, `onStop?: () => void`, `focusableWhenDisabled?: boolean`
- **PromptInputAttachments** `showNewest?: boolean`
- **PromptInputAttachment** `size?: "default" | "sm" | "xs"`, `orientation?: "horizontal" | "vertical"`, `state?: "done" | "error" | "idle" | "processing" | "uploading"`, `data: PromptInputFile`
- **PromptInputActionMenu** `defaultOpen?: boolean`, `loopFocus?: boolean`, `highlightItemOnHover?: boolean`, `modal?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `open?: boolean`, `orientation?: "horizontal" | "vertical"`, `disabled?: boolean`, `closeParentOnEsc?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **PromptInputActionMenuTrigger** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `focusableWhenDisabled?: boolean`
- **PromptInputActionMenuContent** `fromKey?: boolean`, `anchor?`, `sideOffset?: OffsetFunction | number`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `id?: string`, `finalFocus?`, `align?: "center" | "end" | "start"`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`
- **PromptInputActionMenuItem** `inset?: boolean`, `onSelect?: MenuSelectHandler`, `variant?: "default" | "destructive"`, `hotkey?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `label?: string`, `id?: string`, `closeOnClick?: boolean`
- **PromptInputActionAddAttachments** `inset?: boolean`, `onSelect?: MenuSelectHandler`, `variant?: "default" | "destructive"`, `hotkey?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `label?: string`, `id?: string`, `closeOnClick?: boolean`
- **PromptInputSelect** `inputRef?`, `name?: string`, `form?: string`, `autoComplete?: string`, `id?: string`, `required?: boolean`, `readOnly?: boolean`, `disabled?: boolean`, `multiple?: Multiple`, `highlightItemOnHover?: boolean`, `onItemHighlighted?: (itemValue: Value | undefined) => void`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `open?: boolean`, `modal?: boolean`, `items?`, `itemToStringLabel?: (itemValue: Value) => string`, `itemToStringValue?: (itemValue: Value) => string`, `isItemEqualToValue?: (itemValue: Value, value: Value) => boolean`, `defaultValue?: SelectInputValue<Value, Multiple>`, `value?: SelectInputValue<Value, Multiple>`, `onValueChange?`
- **PromptInputSelectTrigger** `size?: "default" | "sm"`, `wrap?: boolean`, `variant?: "default" | "plain"`, `disabled?: boolean`
- **PromptInputSelectContent** `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `finalFocus?`, `alignItemWithTrigger?: boolean`
- **PromptInputSelectItem** `value?: any`, `disabled?: boolean`, `label?: string`
- **PromptInputSelectValue** `placeholder?`
- **PromptInputSpeechButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `status?: "idle" | "recording" | "waiting"`, `focusableWhenDisabled?: boolean`
- **PromptInputMicrophoneMeter** `levels: number[]`, `seconds?: number`, `available?: boolean`

## Usage

```tsx
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@prismshadow/penguin-kit"
```

```tsx
<PromptInput onSubmit={({ text, files }) => console.log(text, files)}>
  <PromptInputTextarea placeholder="Ask the agent to change your code…" />
  <PromptInputFooter>
    <PromptInputTools />
    <PromptInputSubmit status="streaming" onStop={() => console.log("stop")} />
  </PromptInputFooter>
</PromptInput>
```

`onSubmit` gets `{ text, files }`. When it returns or its promise resolves, the text and files are cleared, or kept if the result is `false`. If you control the text with `value`, clear it yourself.

## Composition

```text
PromptInput
├── PromptInputHeader
│   └── PromptInputAttachments
│       └── PromptInputAttachment
├── PromptInputBody
│   └── PromptInputTextarea
└── PromptInputFooter
    ├── PromptInputTools
    │   ├── PromptInputButton
    │   ├── PromptInputActionMenu
    │   │   ├── PromptInputActionMenuTrigger
    │   │   └── PromptInputActionMenuContent
    │   │       ├── PromptInputActionAddAttachments
    │   │       └── PromptInputActionMenuItem
    │   ├── PromptInputSelect
    │   │   ├── PromptInputSelectTrigger
    │   │   │   └── PromptInputSelectValue
    │   │   └── PromptInputSelectContent
    │   │       └── PromptInputSelectItem
    │   ├── PromptInputMicrophoneMeter
    │   └── ModelSelector
    ├── Context
    ├── PromptInputSpeechButton
    └── PromptInputSubmit
```

For a conversation’s composer, use the raised card with `inline`, and a row of details under it:

```text
PromptInputDock
├── PromptInput variant="raised" inline
│   ├── PromptInputHeader
│   │   └── PromptInputAttachments
│   ├── PromptInputTextarea
│   ├── PromptInputFooter
│   │   ├── PromptInputTools
│   │   │   └── PromptInputActionMenu
│   │   └── PromptInputSubmit
│   └── PromptInputExpand
└── PromptInputDetails
    ├── Button
    │   └── PromptInputDetailsHint (in its Tooltip)
    ├── span (only read)
    └── Context
```

## A whole example

```tsx
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputStatus,
} from "@prismshadow/penguin-kit"

// The prompt is the title of the running session "Fix the flaky upload test" (demo-data `sessions.uploadTest`).
const statuses: { status: PromptInputStatus; label: string }[] = [
  { status: "ready", label: "Ready" },
  { status: "submitted", label: "Waiting for the reply" },
  { status: "streaming", label: "Replying" },
  { status: "error", label: "Couldn’t send" },
]

export function PromptInputStatusDemo() {
  return (
    <div className="mx-auto grid w-full max-w-lg gap-3 py-6">
      {statuses.map(({ status, label }) => (
        <PromptInput key={status}>
          <PromptInputTextarea
            defaultValue={status === "ready" ? "" : "Fix the flaky upload test"}
            placeholder="Ask anything"
            className="min-h-0"
          />
          <PromptInputFooter>
            <PromptInputTools>
              <span className="text-muted-foreground px-1 text-xs">{label}</span>
            </PromptInputTools>
            <PromptInputSubmit status={status} onStop={() => {}} />
          </PromptInputFooter>
        </PromptInput>
      ))}
    </div>
  )
}
```
