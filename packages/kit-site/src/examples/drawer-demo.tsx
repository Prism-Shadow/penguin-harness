"use client"

import * as React from "react"
import { toast } from "@prismshadow/penguin-kit"

import { useIsMobile } from "@prismshadow/penguin-kit"
import { Badge } from "@prismshadow/penguin-kit"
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

const runTimes = [
  {
    value: "now",
    id: "run-now",
    label: "Now",
    description: "build-box-02 is free",
    badge: "Fastest",
  },
  {
    value: "18-00",
    id: "run-18-00",
    label: "18:00",
    description: "After the team’s last push",
  },
  {
    value: "22-00",
    id: "run-22-00",
    label: "22:00",
    description: "Off-peak, at half the GPU price",
  },
  {
    value: "02-00",
    id: "run-02-00",
    label: "02:00",
    description: "With the nightly dependency audit",
  },
]

export function DrawerDemo() {
  const [open, setOpen] = React.useState(false)
  const [runTime, setRunTime] = React.useState("now")
  const isMobile = useIsMobile()

  function handleConfirm() {
    const selected = runTimes.find((time) => time.value === runTime)

    if (!selected) {
      return
    }

    setOpen(false)
    toast("Run scheduled", {
      description: selected.label,
    })
  }

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      showSwipeHandle={isMobile}
      swipeDirection={isMobile ? "down" : "right"}
    >
      <DrawerTrigger render={<Button variant="outline" />}>
        Schedule run
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>When should the run start?</DrawerTitle>
        </DrawerHeader>
        <div className="flex-1 scroll-fade overflow-y-auto p-4">
          <RadioGroup
            value={runTime}
            onValueChange={setRunTime}
            className="gap-2"
          >
            {runTimes.map((time) => (
              <FieldLabel key={time.value} htmlFor={time.id}>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle className="flex items-center gap-2">
                      {time.label}
                      {time.badge ? (
                        <Badge variant="secondary">{time.badge}</Badge>
                      ) : null}
                    </FieldTitle>
                    <FieldDescription>{time.description}</FieldDescription>
                  </FieldContent>
                  <RadioGroupItem value={time.value} id={time.id} />
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </div>
        <DrawerFooter>
          <Button onClick={handleConfirm} className="h-[34px]">
            Schedule run
          </Button>
          <DrawerClose render={<Button variant="outline" />}>
            Cancel
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
