"use client"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@prismshadow/penguin-kit"

import { models as modelInfo, sessionModels } from "../blocks/demo-data"

// The session models, the default (Claude Opus 5.5) first, then two other providers.
const models = [...sessionModels, modelInfo.gpt, modelInfo.gemini].map((model) => model.name)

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
