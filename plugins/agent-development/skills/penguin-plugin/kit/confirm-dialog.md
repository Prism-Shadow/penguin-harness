# Confirm Dialog

One question before a step with a consequence, with its two answers.

Import from `@prismshadow/penguin-kit`: `ConfirmDialog`.

## Props

- **ConfirmDialog** `open?: boolean`, `onOpenChangeComplete?: (open: boolean) => void`, `title`, `description?`, `icon?`, `confirmLabel`, `cancelLabel?`, `variant?: "default" | "destructive"`, `busy?: boolean`, `confirmDisabled?: boolean`, `secondaryAction?: { label: ReactNode; onClick: () => void; }`, `onConfirm: () => void`, `onClose: () => void`

## Usage

```tsx
import { ConfirmDialog } from "@prismshadow/penguin-kit"
```

```tsx fragment
<ConfirmDialog
  open={open}
  title="Delete “website”?"
  description="Its 12 files are deleted from this computer. This can’t be undone."
  confirmLabel="Delete"
  variant="destructive"
  busy={deleting}
  onClose={close}
  onConfirm={remove}
/>
```

It doesn’t close on its action. Close it when the step is done, or leave it open and show the error as its `children`.

## A whole example

```tsx
import * as React from "react"
import { Button, ConfirmDialog } from "@prismshadow/penguin-kit"

export function ConfirmDialogDemo() {
  const [open, setOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Delete workspace
      </Button>
      <ConfirmDialog
        open={open}
        title="Delete “website”?"
        description="Its 12 files are deleted from this computer. This can’t be undone."
        confirmLabel="Delete"
        variant="destructive"
        busy={busy}
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setBusy(true)
          setTimeout(() => {
            setBusy(false)
            setOpen(false)
          }, 1200)
        }}
      />
    </>
  )
}
```
