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

const MACHINES = [
  { label: "This Mac", value: "local" },
  { label: "Build server", value: "build" },
  { label: "GPU box", value: "gpu" },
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
                <SelectItem key={item.value} value={item.value}>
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
