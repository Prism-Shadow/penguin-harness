import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export function SelectDisabled() {
  const items = [
    { label: "Choose a machine", value: null },
    { label: "This machine", value: "local" },
    { label: machines.buildBox.name, value: "build-box-02" },
    // gpu-runner is offline.
    { label: machines.gpuRunner.name, value: "gpu-runner", disabled: !machines.gpuRunner.online },
  ]
  return (
    <Select items={items} disabled>
      <SelectTrigger className="w-full max-w-48" aria-label="Machine">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items
            .filter((item) => item.value !== null)
            .map((item) => (
              <SelectItem
                key={item.value}
                value={item.value}
                disabled={item.disabled}
              >
                {item.label}
              </SelectItem>
            ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
