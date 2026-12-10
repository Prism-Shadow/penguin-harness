"use client"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@prismshadow/penguin-kit"
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

import { machines as demoMachines } from "../blocks/demo-data"

// The three machines from the shared demo data.
const machines = [
  { value: "local", label: "This Mac", detail: "macOS, online" },
  { value: demoMachines.buildBox.name, label: demoMachines.buildBox.name, detail: "Linux, online" },
  { value: demoMachines.gpuRunner.name, label: demoMachines.gpuRunner.name, detail: "Linux, offline" },
]

export function ComboboxWithCustomItems() {
  return (
    <Combobox
      items={machines}
      itemToStringValue={(machine: (typeof machines)[number]) => machine.label}
    >
      <ComboboxInput placeholder="Search machines…" />
      <ComboboxContent>
        <ComboboxEmpty>No machines found.</ComboboxEmpty>
        <ComboboxList>
          {(machine) => (
            <ComboboxItem key={machine.value} value={machine}>
              <Item size="xs" className="p-0">
                <ItemContent>
                  <ItemTitle className="whitespace-nowrap">
                    {machine.label}
                  </ItemTitle>
                  <ItemDescription>
                    {machine.detail}
                  </ItemDescription>
                </ItemContent>
              </Item>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
