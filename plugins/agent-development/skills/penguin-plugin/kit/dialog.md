# Dialog

A window over the page for one short task. The page behind waits until it closes.

Import from `@prismshadow/penguin-kit`: `Dialog`, `DialogBody`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`.

## Props

- **Dialog** `open?: boolean`, `defaultOpen?: boolean`, `modal?: "trap-focus" | boolean`, `onOpenChange?: (open: boolean) => void`, `onOpenChangeComplete?: (open: boolean) => void`, `disablePointerDismissal?: boolean`, `triggerId?: string`, `defaultTriggerId?: string`
- **DialogContent** `initialFocus?`, `finalFocus?`, `showCloseButton?: boolean`, `placement?: "center" | "top"`
- **DialogFooter** `showCloseButton?: boolean`
- **DialogOverlay** `forceRender?: boolean`
- **DialogPortal** `keepMounted?: boolean`, `container?: HTMLElement | RefObject<HTMLElement | ShadowRoot | null> | ShadowRoot`
- **DialogTrigger** `payload?: unknown`, `id?: string`

## Usage

```tsx
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Dialog>
  <DialogTrigger>Rename</DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Rename session</DialogTitle>
      <DialogDescription>
        The new name shows in the sidebar and in shared links.
      </DialogDescription>
    </DialogHeader>
  </DialogContent>
</Dialog>
```

## Composition

Use the following composition to build a `Dialog`:

```text
Dialog
├── DialogTrigger
└── DialogContent
    ├── DialogHeader
    │   ├── DialogTitle
    │   └── DialogDescription
    ├── DialogBody
    └── DialogFooter
```

`DialogContent` is a flex column, not a grid as in shadcn/ui. To lay children out in a grid, wrap them in a `div` with the grid classes.

Use a `DialogBody` for any dialog with more than about four fields, or with anything that can grow: a list, an expanding section, a fetched result. Put everything between the header and the footer in it. The body is then the one part that scrolls, and the header and the footer stay in place.

A hairline marks an edge of the body that hides content. While it overflows it is a tab stop, a region named by the dialog’s title or by your `aria-label`, so keyboard users can scroll it. Without a `DialogBody`, the whole `DialogContent` scrolls, but the header, the footer and the close button still stay on screen: they stick to the top and the bottom while the fields scroll between them.

A dialog opened over another dialog draws no second scrim. The parent dims instead, so only the child reads as active.

The parent’s brightness is `--dialog-nested-dim`, 0.7 in light mode and 0.55 in dark mode, the tone of the page under the scrim. This holds whether the child is rendered inside the parent or elsewhere in the tree, such as an unsaved-changes prompt mounted once at the app root.

## A whole example

```tsx
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"

export function DialogNoCloseButton() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Install update
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Installing update</DialogTitle>
          <DialogDescription>The app restarts when it finishes.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}
```
