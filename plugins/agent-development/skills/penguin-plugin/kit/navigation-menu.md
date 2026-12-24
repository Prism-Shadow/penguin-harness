# Navigation Menu

Top-level links that open panels of destinations, for an app or site header.

Import from `@prismshadow/penguin-kit`: `NavigationMenu`, `NavigationMenuContent`, `NavigationMenuIndicator`, `NavigationMenuItem`, `NavigationMenuLink`, `NavigationMenuList`, `NavigationMenuTrigger`, `navigationMenuTriggerStyle`, `NavigationMenuPositioner`.

## Props

- **NavigationMenu** `onOpenChangeComplete?: (open: boolean) => void`, `value?: any`, `defaultValue?: any`, `onValueChange?: (value: any) => void`, `delay?: number`, `closeDelay?: number`, `orientation?: "horizontal" | "vertical"`, `align?: "center" | "end" | "start"`
- **NavigationMenuContent** `keepMounted?: boolean`
- **NavigationMenuItem** `value?: any`
- **NavigationMenuLink** `active?: boolean`, `closeOnClick?: boolean`
- **NavigationMenuTrigger** `disabled?: boolean`
- **NavigationMenuPositioner** `anchor?`, `positionMethod?: "absolute" | "fixed"`, `side?: "bottom" | "inline-end" | "inline-start" | "left" | "right" | "top"`, `sideOffset?: OffsetFunction | number`, `align?: "center" | "end" | "start"`, `alignOffset?: OffsetFunction | number`, `collisionBoundary?`, `collisionPadding?`, `sticky?: boolean`, `arrowPadding?: number`, `disableAnchorTracking?: boolean`, `collisionAvoidance?: SideFlipMode | SideShiftMode`

## Usage

```tsx
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<NavigationMenu>
  <NavigationMenuList>
    <NavigationMenuItem>
      <NavigationMenuTrigger>Machines</NavigationMenuTrigger>
      <NavigationMenuContent>
        <NavigationMenuLink href="#machines/this-mac">This machine</NavigationMenuLink>
      </NavigationMenuContent>
    </NavigationMenuItem>
  </NavigationMenuList>
</NavigationMenu>
```

## Composition

Use the following composition to build a `NavigationMenu`:

```text
NavigationMenu
├── NavigationMenuList
│   ├── NavigationMenuItem
│   │   ├── NavigationMenuTrigger
│   │   └── NavigationMenuContent
│   │       ├── NavigationMenuLink
│   │       └── NavigationMenuLink
│   └── NavigationMenuItem
│       └── NavigationMenuLink
└── NavigationMenuIndicator
```
