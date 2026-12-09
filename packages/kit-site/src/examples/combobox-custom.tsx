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

const machines = [
  { value: "build-box-01", label: "build-box-01", detail: "Linux, online" },
  { value: "build-box-02", label: "build-box-02", detail: "Linux, online" },
  { value: "gpu-runner-01", label: "gpu-runner-01", detail: "Linux, busy" },
  { value: "mia-macbook", label: "mia-macbook", detail: "macOS, online" },
  { value: "win-test-01", label: "win-test-01", detail: "Windows, offline" },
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
