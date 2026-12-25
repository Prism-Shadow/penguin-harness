# Alert Dialog

Asks before an action that can’t be undone, and waits for an answer.

Import from `@prismshadow/penguin-kit`: `AlertDialog`, `AlertDialogAction`, `AlertDialogCancel`, `AlertDialogContent`, `AlertDialogDescription`, `AlertDialogFooter`, `AlertDialogHeader`, `AlertDialogMedia`, `AlertDialogOverlay`, `AlertDialogPortal`, `AlertDialogTitle`, `AlertDialogTrigger`.

## Props

- **AlertDialog** `onOpenChange?: (open: boolean) => void`, `open?: boolean`, `defaultOpen?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `triggerId?: string`, `defaultTriggerId?: string`
- **AlertDialogAction** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`
- **AlertDialogCancel** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`
- **AlertDialogContent** `initialFocus?`, `finalFocus?`, `size?: "default" | "sm"`
- **AlertDialogMedia** `variant?: "default" | "destructive"`
- **AlertDialogOverlay** `forceRender?: boolean`
- **AlertDialogPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **AlertDialogTrigger** `id?: string`, `payload?: unknown`

## Usage

```tsx
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from "@prismshadow/penguin-kit"
```

```tsx
<AlertDialog>
  <AlertDialogTrigger render={<Button variant="outline" />}>
    Delete chat
  </AlertDialogTrigger>
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
      <AlertDialogDescription>
        Its messages and files are removed. This can't be undone.
      </AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
      <AlertDialogAction variant="destructive">Delete chat</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
```

## Composition

Use the following composition to build an `AlertDialog`:

```text
AlertDialog
├── AlertDialogTrigger
└── AlertDialogContent
    ├── AlertDialogHeader
    │   ├── AlertDialogMedia
    │   ├── AlertDialogTitle
    │   └── AlertDialogDescription
    └── AlertDialogFooter
        ├── AlertDialogCancel
        └── AlertDialogAction
```

`AlertDialogContent` is a flex column, not a grid as in shadcn/ui. To lay children out in a grid, wrap them in a `div` with the grid classes.

The footer stands on the dialog’s own surface, with no band or line above it. Inside it an `outline` or `secondary` button is a soft fill without a border, so keep `variant="outline"` for Cancel.

Three ordinary buttons fit on one line. Where one button doesn’t fit, all of them stack at full width, the last one in the markup on top. Add `sm:flex-nowrap` to `AlertDialogFooter` to keep them on one line.

An alert dialog opened from inside a dialog draws no second scrim. The dialog under it dims instead (`--dialog-nested-dim`), so only the alert dialog reads as active. An alert dialog dims the same way under a dialog opened from it.

## A whole example

```tsx
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from "@prismshadow/penguin-kit"

export default function AlertDialogDemo() {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="outline" />}>
        Delete chat
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
          <AlertDialogDescription>
            Its messages and files are removed. This can’t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive">Delete chat</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
```
