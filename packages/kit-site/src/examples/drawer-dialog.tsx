"use client"

import * as React from "react"

import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  Input,
  Label,
  useIsMobile,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export function DrawerDialogDemo() {
  const [open, setOpen] = React.useState(false)
  const isMobile = useIsMobile()

  if (!isMobile) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button variant="outline" />}>
          Rename machine
        </DialogTrigger>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Rename machine</DialogTitle>
            {/* copy-ignore-next-line 41: the same form, once as a dialog and once as a drawer */}
            <DialogDescription>
              Agents and teammates see this name when they pick where to run.
            </DialogDescription>
          </DialogHeader>
          <MachineForm />
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger render={<Button variant="outline" />}>
        Rename machine
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle>Rename machine</DrawerTitle>
          <DrawerDescription>
            Agents and teammates see this name when they pick where to run.
          </DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          <MachineForm />
        </DrawerBody>
        <DrawerFooter>
          <DrawerClose render={<Button variant="outline" />}>Cancel</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}

function MachineForm({ className }: React.ComponentProps<"form">) {
  return (
    <form
      className={cn("grid items-start gap-6", className)}
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="grid gap-3">
        <Label htmlFor="machine-name">Name</Label>
        <Input id="machine-name" defaultValue={machines.buildBox.name} />
      </div>
      <div className="grid gap-3">
        <Label htmlFor="machine-address">Address</Label>
        <Input id="machine-address" defaultValue={machines.buildBox.address} />
      </div>
      <Button type="submit">Save changes</Button>
    </form>
  )
}
