import { Button } from "@prismshadow/penguin-kit"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

export function DrawerNonModal() {
  return (
    <Drawer modal={false} disablePointerDismissal swipeDirection="right">
      <DrawerTrigger render={<Button variant="outline" />}>
        Terminal
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Terminal</DrawerTitle>
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-auto px-4">
          <pre className="font-mono text-xs leading-relaxed">
            {`$ ${testRun.command}\n✓ ${testRun.passed} passed\n✓ ${testRun.skipped} skipped\nDone in ${testRun.seconds}s`}
          </pre>
        </div>
        <DrawerFooter>
          <DrawerClose render={<Button />}>Close</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
