# Context Menu

The actions for what’s under the pointer, opened with a right-click or a long press.

Import from `@prismshadow/penguin-kit`: `ContextMenu`, `ContextMenuTrigger`, `ContextMenuContent`, `ContextMenuItem`, `ContextMenuCheckboxItem`, `ContextMenuRadioItem`, `ContextMenuLabel`, `ContextMenuSeparator`, `ContextMenuShortcut`, `ContextMenuGroup`, `ContextMenuPortal`, `ContextMenuSub`, `ContextMenuSubContent`, `ContextMenuSubTrigger`, `ContextMenuRadioGroup`.

## Props

- **ContextMenu** `onOpenChange?: (open: boolean) => void`, `closeParentOnEsc?: boolean`, `disabled?: boolean`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `orientation?: "horizontal" | "vertical"`, `highlightItemOnHover?: boolean`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `loopFocus?: boolean`
- **ContextMenuTrigger** `popups?: boolean`
- **ContextMenuContent** `id?: string`, `finalFocus?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`
- **ContextMenuItem** `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `closeOnClick?: boolean`, `onSelect?: MenuSelectHandler`, `inset?: boolean`, `variant?: "default" | "destructive"`, `hotkey?: string`
- **ContextMenuCheckboxItem** `defaultChecked?: boolean`, `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `checked?: boolean`, `closeOnClick?: boolean`, `onCheckedChange?: (checked: boolean) => void`, `onSelect?: MenuSelectHandler`, `inset?: boolean`
- **ContextMenuRadioItem** `label?: string`, `id?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `value: any`, `closeOnClick?: boolean`, `onSelect?: MenuSelectHandler`, `inset?: boolean`
- **ContextMenuLabel** `inset?: boolean`
- **ContextMenuSeparator** `orientation?: "horizontal" | "vertical"`
- **ContextMenuPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **ContextMenuSub** `onOpenChange?: (open: boolean) => void`, `closeParentOnEsc?: boolean`, `disabled?: boolean`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `orientation?: "horizontal" | "vertical"`, `highlightItemOnHover?: boolean`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `loopFocus?: boolean`
- **ContextMenuSubContent** `id?: string`, `finalFocus?`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `collisionPadding?`
- **ContextMenuSubTrigger** `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `label?: string`, `id?: string`, `disabled?: boolean`, `delay?: number`, `closeDelay?: number`, `openOnHover?: boolean`, `inset?: boolean`
- **ContextMenuRadioGroup** `value?: any`, `defaultValue?: any`, `onValueChange?: (value: any) => void`, `disabled?: boolean`

## Usage

```tsx
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<ContextMenu>
  <ContextMenuTrigger>Right click here</ContextMenuTrigger>
  <ContextMenuContent>
    <ContextMenuItem hotkey="p">Pin</ContextMenuItem>
    <ContextMenuItem hotkey="r">Rename</ContextMenuItem>
    <ContextMenuItem hotkey="l">Copy link</ContextMenuItem>
    <ContextMenuItem hotkey="a">Archive</ContextMenuItem>
  </ContextMenuContent>
</ContextMenu>
```

## Composition

Use the following composition to build a `ContextMenu`:

```text
ContextMenu
├── ContextMenuTrigger
└── ContextMenuContent
    ├── ContextMenuGroup
    │   ├── ContextMenuLabel
    │   ├── ContextMenuItem
    │   └── ContextMenuItem
    ├── ContextMenuSeparator
    ├── ContextMenuGroup
    │   ├── ContextMenuLabel
    │   ├── ContextMenuCheckboxItem
    │   └── ContextMenuCheckboxItem
    ├── ContextMenuSeparator
    ├── ContextMenuGroup
    │   ├── ContextMenuLabel
    │   └── ContextMenuRadioGroup
    │       ├── ContextMenuRadioItem
    │       └── ContextMenuRadioItem
    └── ContextMenuSub
        ├── ContextMenuSubTrigger
        └── ContextMenuSubContent
            └── ContextMenuGroup
                ├── ContextMenuItem
                └── ContextMenuItem
```

## A whole example

```tsx
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@prismshadow/penguin-kit"

export function ContextMenuBasic() {
  return (
    <ContextMenu>
      <ContextMenuTrigger
        tabIndex={0}
        className="flex aspect-video w-full max-w-xs items-center justify-center rounded-xl border border-dashed text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span className="hidden pointer-fine:inline-block">
          Right click or press Shift+F10
        </span>
        <span className="hidden pointer-coarse:inline-block">
          Long press here
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem>Open</ContextMenuItem>
          <ContextMenuItem disabled>Resume</ContextMenuItem>
          <ContextMenuItem>Pin</ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  )
}
```
