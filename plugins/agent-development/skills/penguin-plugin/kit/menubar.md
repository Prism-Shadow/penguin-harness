# Menubar

A desktop app’s row of window menus.

Import from `@prismshadow/penguin-kit`: `Menubar`, `MenubarPortal`, `MenubarMenu`, `MenubarTrigger`, `MenubarContent`, `MenubarGroup`, `MenubarSeparator`, `MenubarLabel`, `MenubarItem`, `MenubarShortcut`, `MenubarCheckboxItem`, `MenubarRadioGroup`, `MenubarRadioItem`, `MenubarSub`, `MenubarSubTrigger`, `MenubarSubContent`.

## Props

- **Menubar** `modal?: boolean`, `disabled?: boolean`, `orientation?: "horizontal" | "vertical"`, `loopFocus?: boolean`
- **MenubarPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **MenubarMenu** `defaultOpen?: boolean`, `loopFocus?: boolean`, `highlightItemOnHover?: boolean`, `modal?: boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `open?: boolean`, `orientation?: "horizontal" | "vertical"`, `disabled?: boolean`, `closeParentOnEsc?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **MenubarTrigger** `disabled?: boolean`, `payload?: unknown`, `delay?: number`, `closeDelay?: number`, `openOnHover?: boolean`
- **MenubarContent** `id?: string`, `finalFocus?`, `anchor?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `fromKey?: boolean`
- **MenubarSeparator** `orientation?: "horizontal" | "vertical"`
- **MenubarLabel** `inset?: boolean`
- **MenubarItem** `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `closeOnClick?: boolean`, `onSelect?: MenuSelectHandler`, `inset?: boolean`, `variant?: "default" | "destructive"`, `hotkey?: string`
- **MenubarCheckboxItem** `defaultChecked?: boolean`, `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `checked?: boolean`, `closeOnClick?: boolean`, `onCheckedChange?: (checked: boolean) => void`, `onSelect?: MenuSelectHandler`, `inset?: boolean`
- **MenubarRadioGroup** `value?: any`, `defaultValue?: any`, `onValueChange?: (value: any) => void`, `disabled?: boolean`
- **MenubarRadioItem** `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `value: any`, `closeOnClick?: boolean`, `onSelect?: MenuSelectHandler`, `inset?: boolean`
- **MenubarSub** `onOpenChange?: (open: boolean) => void`, `closeParentOnEsc?: boolean`, `disabled?: boolean`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `orientation?: "horizontal" | "vertical"`, `highlightItemOnHover?: boolean`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `loopFocus?: boolean`
- **MenubarSubTrigger** `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `label?: string`, `id?: string`, `disabled?: boolean`, `delay?: number`, `closeDelay?: number`, `openOnHover?: boolean`, `inset?: boolean`
- **MenubarSubContent** `id?: string`, `finalFocus?`, `anchor?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`, `fromKey?: boolean`

## Usage

```tsx
import {
  Menubar,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Menubar>
  <MenubarMenu>
    <MenubarTrigger>File</MenubarTrigger>
    <MenubarContent>
      <MenubarGroup>
        <MenubarItem>
          New chat <MenubarShortcut>⌘N</MenubarShortcut>
        </MenubarItem>
        <MenubarItem>Open Project…</MenubarItem>
      </MenubarGroup>
      <MenubarSeparator />
      <MenubarGroup>
        <MenubarItem>Move to Project</MenubarItem>
        <MenubarItem>Close window</MenubarItem>
      </MenubarGroup>
    </MenubarContent>
  </MenubarMenu>
</Menubar>
```

## Composition

Use the following composition to build a `Menubar`:

```text
Menubar
├── MenubarMenu
│   ├── MenubarTrigger
│   └── MenubarContent
│       ├── MenubarGroup
│       │   ├── MenubarLabel
│       │   ├── MenubarItem
│       │   └── MenubarItem
│       ├── MenubarSeparator
│       ├── MenubarGroup
│       │   ├── MenubarLabel
│       │   ├── MenubarCheckboxItem
│       │   └── MenubarCheckboxItem
│       ├── MenubarSeparator
│       ├── MenubarGroup
│       │   ├── MenubarLabel
│       │   └── MenubarRadioGroup
│       │       ├── MenubarRadioItem
│       │       └── MenubarRadioItem
│       └── MenubarSub
│           ├── MenubarSubTrigger
│           └── MenubarSubContent
│               └── MenubarGroup
│                   ├── MenubarLabel
│                   ├── MenubarItem
│                   └── MenubarItem
└── MenubarMenu
    ├── MenubarTrigger
    └── MenubarContent
        └── MenubarGroup
            ├── MenubarLabel
            ├── MenubarItem
            └── MenubarItem
```

## A whole example

```tsx
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from "@prismshadow/penguin-kit"

export function MenubarCheckbox() {
  return (
    <Menubar className="w-72">
      <MenubarMenu>
        <MenubarTrigger>View</MenubarTrigger>
        <MenubarContent className="w-64">
          <MenubarCheckboxItem checked>Show sidebar</MenubarCheckboxItem>
          <MenubarCheckboxItem>Show dock</MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarItem inset>
            Zoom in <MenubarShortcut>⌘+</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled inset>
            Zoom out <MenubarShortcut>⌘-</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger>Transcript</MenubarTrigger>
        <MenubarContent>
          <MenubarCheckboxItem checked>Show tool calls</MenubarCheckboxItem>
          <MenubarCheckboxItem>Show reasoning</MenubarCheckboxItem>
          <MenubarCheckboxItem>Show token counts</MenubarCheckboxItem>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
  )
}
```
