"use client"

import {
  Button,
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@prismshadow/penguin-kit"

export function MotionDrawer() {
  return (
    <Drawer showSwipeHandle swipeDirection="down">
      <DrawerTrigger render={<Button variant="outline" data-motion-action="open" />}>Open the drawer</DrawerTrigger>
      <DrawerContent data-motion-target>
        <DrawerHeader>
          <DrawerTitle>Approve the command?</DrawerTitle>
          <DrawerDescription>Drag the handle down and let go: a flick closes it, a slow drag settles back.</DrawerDescription>
        </DrawerHeader>
        <DrawerFooter>
          <Button>Allow gh pr create</Button>
          <DrawerClose render={<Button variant="outline" />}>Hold</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
