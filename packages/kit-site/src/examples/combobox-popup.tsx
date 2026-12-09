"use client"

import { Button } from "@prismshadow/penguin-kit"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@prismshadow/penguin-kit"

const machines = [
  { value: "", label: "Select a machine", detail: "" },
  { value: "build-box-01", label: "build-box-01", detail: "Linux, online" },
  { value: "build-box-02", label: "build-box-02", detail: "Linux, online" },
  { value: "gpu-runner-01", label: "gpu-runner-01", detail: "Linux, busy" },
  { value: "mia-macbook", label: "mia-macbook", detail: "macOS, online" },
  { value: "win-test-01", label: "win-test-01", detail: "Windows, offline" },
]

export function ComboboxPopup() {
  return (
    <>
      <Combobox items={machines} defaultValue={machines[0]}>
        <ComboboxTrigger
          aria-label="Machine"
          render={
            <Button
              variant="outline"
              className="w-64 justify-between font-normal"
            />
          }
        >
          <ComboboxValue />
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
