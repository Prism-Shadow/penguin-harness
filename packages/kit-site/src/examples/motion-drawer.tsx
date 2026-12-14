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

/** Rests closed with its trigger: the page shows a button, and a press shows the motion. */
export function MotionDrawer() {
  return (
    <Drawer showSwipeHandle swipeDirection="down">
      <DrawerTrigger render={<Button variant="outline" data-motion-action="open" />}>Open the drawer</DrawerTrigger>
      <DrawerContent data-motion-target>
        <DrawerHeader>
          <DrawerTitle>
            Allow <code className="font-mono">gh pr create</code> to run?
          </DrawerTitle>
          <DrawerDescription>Opens a pull request from fix/refresh to main.</DrawerDescription>
        </DrawerHeader>
        <DrawerFooter>
          <Button>Allow once</Button>
          <DrawerClose render={<Button variant="outline" />}>Deny</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
