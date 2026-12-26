import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Drawer,
  DrawerBody,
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
        <DrawerBody>
          <CodeBlock size="sm">
            <CodeBlockContent>
              {`$ ${testRun.command}\n✓ ${testRun.passed} passed\n✓ ${testRun.skipped} skipped\nDone in ${testRun.seconds}s`}
            </CodeBlockContent>
          </CodeBlock>
        </DrawerBody>
        <DrawerFooter>
          <DrawerClose render={<Button />}>Close</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
