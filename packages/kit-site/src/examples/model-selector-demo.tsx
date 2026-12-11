"use client"

import * as React from "react"

import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorLogo,
  ModelSelectorName,
  ModelSelectorShortcut,
  ModelSelectorTrigger,
} from "@prismshadow/penguin-kit"

// Provider marks come from Simple Icons; with no mark (OpenAI) the logo shows the initial.
import { brandMark } from "../site/brand-mark"

import { contextLabel, modelContextK, models as demoModels } from "../blocks/demo-data"

// The models by provider, each with its context window from demo-data.
const providers = (["Anthropic", "OpenAI", "Google"] as const).map((name) => ({
  name,
  models: (Object.keys(demoModels) as (keyof typeof demoModels)[])
    .filter((key) => demoModels[key].provider === name)
    .map((key) => ({ id: demoModels[key].id, name: demoModels[key].name, context: contextLabel(modelContextK[key]) })),
}))

const models = providers.flatMap((provider) =>
  provider.models.map((model) => ({ ...model, provider: provider.name }))
)

export function ModelSelectorDemo() {
  const [value, setValue] = React.useState<string>(demoModels.opus.id)
  const current = models.find((model) => model.id === value) ?? models[0]

  return (
    <ModelSelector value={value} onValueChange={setValue}>
      <ModelSelectorTrigger variant="outline">
        <ModelSelectorLogo provider={current.provider}>{brandMark(current.provider)}</ModelSelectorLogo>
        <ModelSelectorName>{current.name}</ModelSelectorName>
      </ModelSelectorTrigger>
      <ModelSelectorContent side="bottom">
        <ModelSelectorInput />
        <ModelSelectorList>
          <ModelSelectorEmpty />
          {providers.map((provider) => (
            <ModelSelectorGroup key={provider.name} heading={provider.name}>
              {provider.models.map((model) => (
                <ModelSelectorItem key={model.id} value={model.id} keywords={[model.name, provider.name]}>
                  <ModelSelectorLogo provider={provider.name}>{brandMark(provider.name)}</ModelSelectorLogo>
                  <ModelSelectorName>{model.name}</ModelSelectorName>
                  <ModelSelectorShortcut>{model.context}</ModelSelectorShortcut>
                </ModelSelectorItem>
              ))}
            </ModelSelectorGroup>
          ))}
        </ModelSelectorList>
      </ModelSelectorContent>
    </ModelSelector>
  )
}
