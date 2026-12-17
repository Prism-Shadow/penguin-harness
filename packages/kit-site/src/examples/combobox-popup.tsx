"use client"

import {
  Button,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@prismshadow/penguin-kit"

import { machines as demoMachines } from "../blocks/demo-data"

// The three machines from the shared demo data.
const machines = [
  { value: "local", label: "This machine", detail: "macOS, online" },
  { value: demoMachines.buildBox.name, label: demoMachines.buildBox.name, detail: "Linux, online" },
  { value: demoMachines.gpuRunner.name, label: demoMachines.gpuRunner.name, detail: "Linux, offline" },
]

export function ComboboxPopup() {
  return (
    <>
      <Combobox items={machines} defaultValue={null}>
        <ComboboxTrigger
          aria-label="Machine"
          render={
            <Button
              variant="outline"
              className="w-64 justify-between font-normal data-placeholder:text-muted-foreground"
            />
          }
        >
          <ComboboxValue placeholder="Select a machine" />
        </ComboboxTrigger>
        <ComboboxContent>
          <ComboboxInput showTrigger={false} placeholder="Search machines…" />
          <ComboboxEmpty>No machines found.</ComboboxEmpty>
          <ComboboxList>
            {(item) => (
              <ComboboxItem key={item.value} value={item}>
                {item.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </>
  )
}
