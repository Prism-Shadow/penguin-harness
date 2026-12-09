"use client"

import * as React from "react"

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function PatternNotifyDialogSuccess() {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Item size="sm" variant="outline" className="w-full max-w-sm">
        <ItemContent>
          <ItemTitle>Refactor auth</ItemTitle>
          <ItemDescription>12 files changed</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            Archive
          </Button>
        </ItemActions>
      </Item>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Success!</DialogTitle>
            <DialogDescription>The session was archived successfully.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>OK</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
