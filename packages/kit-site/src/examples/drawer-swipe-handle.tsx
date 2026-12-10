"use client"

import {
  Button,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
} from "@prismshadow/penguin-kit"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@prismshadow/penguin-kit"

import { machines, models, sessionChanges, sessionClock, sessions } from "../blocks/demo-data"

// The running session on build-box-02 (sessions.migrate in the shared demo data).
const session = sessions.migrate
const changes = sessionChanges(session)

export function DrawerSwipeHandle() {
  return (
    <Drawer showSwipeHandle>
      <DrawerTrigger render={<Button variant="secondary" />}>
        Session details
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Session details</DrawerTitle>
          <DrawerDescription>Migrate settings forms to Field</DrawerDescription>
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4">
          <DescriptionList>
            <DescriptionListItem>
              <DescriptionListTerm>Status</DescriptionListTerm>
              <DescriptionListDetails>Running</DescriptionListDetails>
            </DescriptionListItem>
            <DescriptionListItem>
              <DescriptionListTerm>Model</DescriptionListTerm>
              <DescriptionListDetails>{models[session.model].name}</DescriptionListDetails>
            </DescriptionListItem>
            <DescriptionListItem>
              <DescriptionListTerm>Machine</DescriptionListTerm>
              <DescriptionListDetails>{machines.buildBox.name}</DescriptionListDetails>
            </DescriptionListItem>
            <DescriptionListItem>
              <DescriptionListTerm>Started</DescriptionListTerm>
              <DescriptionListDetails>{`Today at ${sessionClock(session, "en")}`}</DescriptionListDetails>
            </DescriptionListItem>
            <DescriptionListItem>
              <DescriptionListTerm>Changes</DescriptionListTerm>
              <DescriptionListDetails>
                {`${changes.files} files, +${changes.added} −${changes.removed}`}
              </DescriptionListDetails>
            </DescriptionListItem>
          </DescriptionList>
        </div>
        <DrawerFooter>
          <DrawerClose render={<Button />}>Close</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
