# Context Menu

The actions for what’s under the pointer, opened with a right-click or a long press.

Import from `@prismshadow/penguin-kit`: `ContextMenu`, `ContextMenuTrigger`, `ContextMenuContent`, `ContextMenuItem`, `ContextMenuCheckboxItem`, `ContextMenuRadioItem`, `ContextMenuLabel`, `ContextMenuSeparator`, `ContextMenuShortcut`, `ContextMenuGroup`, `ContextMenuPortal`, `ContextMenuSub`, `ContextMenuSubContent`, `ContextMenuSubTrigger`, `ContextMenuRadioGroup`.

## Props

- **ContextMenu** `onOpenChange?: (open: boolean) => void`, `closeParentOnEsc?: boolean`, `defaultOpen?: boolean`, `loopFocus?: boolean`, `highlightItemOnHover?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `open?: boolean`, `orientation?: "horizontal" | "vertical"`, `disabled?: boolean`
- **ContextMenuTrigger** `popups?: boolean`, `showsOpen?: boolean`
- **ContextMenuContent** `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `id?: string`, `finalFocus?`
- **ContextMenuItem** `inset?: boolean`, `onSelect?: MenuSelectHandler`, `variant?: "default" | "destructive"`, `hotkey?: string`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `label?: string`, `id?: string`, `closeOnClick?: boolean`
- **ContextMenuCheckboxItem** `inset?: boolean`, `onSelect?: MenuSelectHandler`, `checked?: boolean`, `defaultChecked?: boolean`, `onCheckedChange?: (checked: boolean) => void`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `label?: string`, `id?: string`, `closeOnClick?: boolean`
- **ContextMenuRadioItem** `inset?: boolean`, `onSelect?: MenuSelectHandler`, `value: any`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `disabled?: boolean`, `label?: string`, `id?: string`, `closeOnClick?: boolean`
- **ContextMenuLabel** `inset?: boolean`
- **ContextMenuSeparator** `orientation?: "horizontal" | "vertical"`
- **ContextMenuPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **ContextMenuSub** `defaultOpen?: boolean`, `loopFocus?: boolean`, `highlightItemOnHover?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `onItemHighlighted?: (highlightedItem: HTMLElement | undefined) => void`, `open?: boolean`, `orientation?: "horizontal" | "vertical"`, `disabled?: boolean`, `onOpenChange?: (open: boolean) => void`, `closeParentOnEsc?: boolean`
- **ContextMenuSubContent** `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionPadding?`, `id?: string`, `finalFocus?`
- **ContextMenuSubTrigger** `inset?: boolean`, `onClick?: (event: BaseUIEvent<MouseEvent<HTMLDivElement, MouseEvent>>) => void`, `label?: string`, `id?: string`, `disabled?: boolean`, `delay?: number`, `closeDelay?: number`, `openOnHover?: boolean`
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
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function ContextMenuBasic() {
  return (
    <ContextMenu>
      <ContextMenuTrigger tabIndex={0} render={<Item variant="outline" className="max-w-xs" />}>
        <ItemContent>
          <ItemTitle>Fix the flaky upload test</ItemTitle>
          <ItemDescription>Right click, long press or Shift+F10</ItemDescription>
        </ItemContent>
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
