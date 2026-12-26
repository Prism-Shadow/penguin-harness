import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

const items = [
  { label: "Choose a machine", value: null },
  { label: "This machine", value: "local" },
  { label: machines.buildBox.name, value: "build-box-02" },
  { label: machines.gpuRunner.name, value: "gpu-runner" },
]

export function SelectDemo() {
  return (
    <Select items={items}>
      <SelectTrigger className="w-full max-w-48" aria-label="Machine">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Machines</SelectLabel>
          {items
            .filter((item) => item.value !== null)
            .map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
