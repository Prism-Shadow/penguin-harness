"use client"

import * as React from "react"
import { ArrowRightIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { ButtonGroup } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

// The three machines from the shared demo data; gpu-runner is offline, so it can't be picked.
const MACHINES = [
  { label: "This Mac", value: "local", disabled: false },
  { label: machines.buildBox.name, value: machines.buildBox.name, disabled: !machines.buildBox.online },
  { label: machines.gpuRunner.name, value: machines.gpuRunner.name, disabled: !machines.gpuRunner.online },
]

export default function ButtonGroupSelect() {
  const [machine, setMachine] = React.useState("local")

  return (
    <ButtonGroup>
      <ButtonGroup>
        <Select
          items={MACHINES}
          value={machine}
          onValueChange={(value) => setMachine(value as string)}
        >
          <SelectTrigger aria-label="Machine">
            {MACHINES.find((item) => item.value === machine)?.label}
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start">
            <SelectGroup>
              {MACHINES.map((item) => (
                <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Input placeholder="pnpm test" className="font-mono" aria-label="Command" />
      </ButtonGroup>
      <ButtonGroup>
        <Button aria-label="Run" size="icon" variant="outline">
          <ArrowRightIcon />
        </Button>
      </ButtonGroup>
    </ButtonGroup>
  )
}
