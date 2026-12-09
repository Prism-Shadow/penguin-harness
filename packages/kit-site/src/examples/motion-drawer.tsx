"use client"

import * as React from "react"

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

/**
 * Opens once, by itself, the first time it scrolls into view, and then rests open so the drag can
 * be tried at once. It does not take the focus when it opens on its own.
 */
export function MotionDrawer() {
  const [open, setOpen] = React.useState(false)
  // Opened by scrolling, not by the person: the focus stays where it was.
  const [auto, setAuto] = React.useState(false)
  const anchor = React.useRef<HTMLSpanElement>(null)
  React.useEffect(() => {
    const el = anchor.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setAuto(true)
          setOpen(true)
          io.disconnect()
        }
      },
      { threshold: 1 }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        setAuto(false)
        setOpen(next)
      }}
      showSwipeHandle swipeDirection="down">
      <span ref={anchor}>
        <DrawerTrigger render={<Button variant="outline" data-motion-action="open" />}>Open the drawer</DrawerTrigger>
      </span>
      <DrawerContent data-motion-target initialFocus={auto ? false : undefined}>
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
