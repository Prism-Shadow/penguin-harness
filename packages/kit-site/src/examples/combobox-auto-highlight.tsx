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

export function ComboboxAutoHighlight() {
  return (
    <Combobox items={models} autoHighlight>
      <ComboboxInput placeholder="Select a model" />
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
