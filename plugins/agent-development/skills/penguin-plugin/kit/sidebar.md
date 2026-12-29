# Sidebar

The app’s side navigation, which collapses to icons or slides off-canvas.

Import from `@prismshadow/penguin-kit`: `Sidebar`, `SidebarColumn`, `SidebarContent`, `SidebarFooter`, `SidebarGroup`, `SidebarGroupAction`, `SidebarGroupContent`, `SidebarGroupLabel`, `SidebarHeader`, `SidebarInput`, `SidebarInset`, `SidebarMenu`, `SidebarMenuAction`, `SidebarMenuBadge`, `SidebarMenuItem`, `SidebarMenuSkeleton`, `SidebarMenuSub`, `SidebarMenuSubButton`, `SidebarMenuSubItem`, `SidebarOpenOnly`, `SidebarProvider`, `SidebarRail`, `SidebarRailOnly`, `SidebarSearch`, `SidebarSeparator`, `SidebarSplitRow`, `SidebarTrigger`, `useSidebar`, `SidebarResizeHandle`, `SidebarMenuButton`, `SidebarMenuIcon`, `sidebarMenuButtonVariants`.

## Props

- **Sidebar** `side?: "left" | "right"`, `variant?: "floating" | "inset" | "sidebar"`, `collapsible?: "icon" | "none" | "offcanvas"`, `layout?: "expanded" | "state"`
- **SidebarContent** `keepRows?: boolean`
- **SidebarMenu** `indicator?: boolean`, `compact?: boolean`
- **SidebarMenuAction** `showOnHover?: boolean`
- **SidebarMenuSkeleton** `showIcon?: boolean`
- **SidebarMenuSubButton** `size?: "md" | "sm"`, `isActive?: boolean`
- **SidebarOpenOnly** `list?: boolean`
- **SidebarProvider** `defaultOpen?: boolean`, `open?: boolean`, `onOpenChange?: (open: boolean) => void`, `keyboardShortcut?: false | string`
- **SidebarSearch** `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string) => void`, `onClear?: () => void`, `variant?: "default" | "plain"`, `touch?: boolean`, `icon?`
- **SidebarSeparator** `orientation?: "horizontal" | "vertical"`
- **SidebarSplitRow** `actions`
- **SidebarTrigger** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `focusableWhenDisabled?: boolean`
- **SidebarResizeHandle** `min?: number`, `max?: number`, `step?: number`, `defaultWidth?: number`, `onReset?: ReactEventHandler<HTMLDivElement> & (() => void)`, `onValueChange?: (width: number) => void`, `onValueCommitted?: (width: number) => void`
- **SidebarMenuButton** `variant?: "default" | "filled" | "outline"`, `size?: "compact" | "default" | "lg" | "sm"`, `isActive?: boolean`, `tooltip?`, `icon?`

## Usage

```tsx title="components/app-sidebar.tsx"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
} from "@prismshadow/penguin-kit"

export function AppSidebar() {
  return (
    <Sidebar>
      <SidebarHeader />
      <SidebarContent>
        <SidebarGroup />
        <SidebarGroup />
      </SidebarContent>
      <SidebarFooter />
    </Sidebar>
  )
}
```

## Composition

The parts nest like this:

```text
SidebarProvider
├── Sidebar
│   ├── SidebarHeader
│   ├── SidebarContent
│   │   ├── SidebarGroup
│   │   │   ├── SidebarGroupLabel
│   │   │   ├── SidebarGroupAction
│   │   │   ├── SidebarGroupContent
│   │   │   └── SidebarMenu
│   │   │       ├── SidebarMenuItem
│   │   │       │   ├── SidebarMenuButton
│   │   │       │   ├── SidebarMenuAction
│   │   │       │   └── SidebarMenuBadge
│   │   │       └── SidebarMenuItem
│   │   │           ├── SidebarMenuButton
│   │   │           └── SidebarMenuSub
│   │   │               ├── SidebarMenuSubItem
│   │   │               └── SidebarMenuSubItem
│   │   └── SidebarGroup
│   │       └── SidebarMenu
│   │           ├── SidebarMenuItem
│   │           └── SidebarMenuItem
│   ├── SidebarFooter
│   └── SidebarRail
├── SidebarInset
└── SidebarTrigger
```

The examples below import these parts:

```tsx
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@prismshadow/penguin-kit"
```

## A whole example

```tsx
import { LifeBuoyIcon, SendIcon } from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@prismshadow/penguin-kit"

export default function AppSidebar() {
  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Help</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive>
                    <LifeBuoyIcon />
                    Support
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton>
                    <SendIcon />
                    Feedback
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  )
}
```
