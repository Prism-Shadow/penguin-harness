# Dock

A panel at the bottom or end of the page, with closable tabs and a size people drag.

Import from `@prismshadow/penguin-kit`: `Dock`, `DockHeader`, `DockTabList`, `DockTab`, `DockTabAction`, `DockActions`, `DockSubBar`, `DockContent`, `DockClose`, `DockResizeHandle`, `DockDropTarget`, `useDock`.

## Props

- **Dock** `side?: "bottom" | "right"`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `topRow?: boolean`, `appear?: boolean`, `value?: any`, `defaultValue?: any`, `onValueChange?: (value: any) => void`
- **DockTabList** `activateOnFocus?: boolean`, `loopFocus?: boolean`
- **DockTab** `onClose?: () => void`, `closeLabel?: string`, `action?`, `value: any`, `disabled?: boolean`
- **DockTabAction** `label: string`
- **DockSubBar** `size?: "default" | "sm"`, `solid?: boolean`
- **DockContent** `value: any`, `keepMounted?: boolean`
- **DockClose** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `focusableWhenDisabled?: boolean`
- **DockResizeHandle** `min?: number`, `max?: number`, `step?: number`, `onValueChange?: (size: number) => void`, `onValueCommitted?: (size: number) => void`
- **DockDropTarget** `box: { left: number; top: number; width: number; height: number; }`, `over?: boolean`

## Usage

```tsx
import {
  Dock,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab,
  DockTabList,
} from "@prismshadow/penguin-kit"
```

```tsx
<Dock side="bottom" defaultValue="terminal">
  <DockResizeHandle />
  <DockHeader>
    <DockTabList>
      <DockTab value="terminal">Terminal</DockTab>
    </DockTabList>
    <DockActions>
      <DockClose />
    </DockActions>
  </DockHeader>
  <DockContent value="terminal">…</DockContent>
</Dock>
```

## Composition

```text
Dock
├── DockResizeHandle
├── DockHeader
│   ├── DockTabList
│   │   └── DockTab
│   └── DockActions
│       └── DockClose
├── DockSubBar
└── DockContent
```
