"use client"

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
