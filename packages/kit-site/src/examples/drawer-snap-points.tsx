"use client"

import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@prismshadow/penguin-kit"

import { machines, minutesAgo, sessionChanges, sessions, toolchain } from "../blocks/demo-data"

const SNAP_POINTS = ["31rem", 1]

// The run log of "Bump Vite and fix the build", running on build-box-02.
const session = sessions.bumpVite
const changes = sessionChanges(session)
const log = [
  `$ pnpm up vite@${toolchain.vite}`,
  `package.json: +${changes.added} −${changes.removed}`,
  "$ pnpm build",
  `vite v${toolchain.vite} building for production...`,
  "transforming...",
]

export function DrawerSnapPoints() {
  return (
    <Drawer snapPoints={SNAP_POINTS} showSwipeHandle>
      <DrawerTrigger render={<Button variant="outline" />}>
        Run log
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Run log</DrawerTitle>
          <DrawerDescription>
            {`${machines.buildBox.name}, started ${minutesAgo(session)} minutes ago.`}
          </DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          <CodeBlock size="sm">
            <CodeBlockContent>{log.join("\n")}</CodeBlockContent>
          </CodeBlock>
        </DrawerBody>
        <DrawerFooter>
          <DrawerClose render={<Button />}>Close</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
