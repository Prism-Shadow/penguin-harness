# Drawer

A panel that slides in from an edge of the screen and swipes away.

Import from `@prismshadow/penguin-kit`: `Drawer`, `DrawerPortal`, `DrawerOverlay`, `DrawerSwipeHandle`, `DrawerTrigger`, `DrawerClose`, `DrawerContent`, `DrawerHeader`, `DrawerBody`, `DrawerFooter`, `DrawerTitle`, `DrawerDescription`.

## Props

- **Drawer** `open?: boolean`, `defaultOpen?: boolean`, `modal?: "trap-focus" | boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `disablePointerDismissal?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`, `swipeDirection?: "down" | "left" | "right" | "up"`, `snapPoints?: DrawerSnapPoint[]`, `snapToSequentialPoints?: boolean`, `snapPoint?: number | string`, `defaultSnapPoint?: number | string`, `onSnapPointChange?: (snapPoint: DrawerSnapPoint | null) => void`, `showSwipeHandle?: boolean`
- **DrawerPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **DrawerOverlay** `forceRender?: boolean`
- **DrawerTrigger** `payload?: unknown`, `id?: string`
- **DrawerContent** `initialFocus?`, `finalFocus?`

## Usage

```tsx
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  Button,
} from "@prismshadow/penguin-kit"
```

```tsx
<Drawer>
  <DrawerTrigger render={<Button variant="outline" />}>Set budget</DrawerTrigger>
  <DrawerContent>
    <DrawerHeader>
      <DrawerTitle>Daily budget</DrawerTitle>
      <DrawerDescription>Sessions in this Project stop at the limit.</DrawerDescription>
    </DrawerHeader>
    <DrawerBody>{/* Content here */}</DrawerBody>
    <DrawerFooter>
      <Button>Save</Button>
      <DrawerClose render={<Button variant="outline" />}>Cancel</DrawerClose>
    </DrawerFooter>
  </DrawerContent>
</Drawer>
```

## Composition

Use the following composition to build a `Drawer`:

```text
Drawer
├── DrawerTrigger
└── DrawerContent
    ├── DrawerHeader
    │   ├── DrawerTitle
    │   └── DrawerDescription
    ├── DrawerBody
    └── DrawerFooter
```

`DrawerContent` composes the portal, overlay, viewport, and popup from Base UI. For lower-level control, `DrawerPortal`, `DrawerOverlay`, and `DrawerSwipeHandle` are also exported.
