"use client"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@prismshadow/penguin-kit"

const models = [
  "Claude Sonnet 5.5",
  "Claude Opus 5.5",
  "Claude Haiku 5.5",
  "GPT-5",
  "Gemini 2.5 Pro",
] as const

export function ComboboxWithClear() {
  return (
    <Combobox items={models} defaultValue={models[0]}>
      <ComboboxInput placeholder="Select a model" showClear />
      <ComboboxContent>
        <ComboboxEmpty>No models found.</ComboboxEmpty>
        <ComboboxList>
          {(item) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
