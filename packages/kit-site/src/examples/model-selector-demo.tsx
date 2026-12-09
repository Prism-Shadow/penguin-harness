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


const providers = [
  {
    name: "Anthropic",
    models: [
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", context: "200k" },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", context: "1M" },
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", context: "200k" },
    ],
  },
  {
    name: "OpenAI",
    models: [
      { id: "gpt-5", name: "GPT-5", context: "400k" },
      { id: "gpt-5-mini", name: "GPT-5 mini", context: "400k" },
    ],
  },
  {
    name: "Google",
    models: [{ id: "gemini-2-5-pro", name: "Gemini 2.5 Pro", context: "1M" }],
  },
]

const models = providers.flatMap((provider) =>
  provider.models.map((model) => ({ ...model, provider: provider.name }))
)

export function ModelSelectorDemo() {
  const [value, setValue] = React.useState("claude-opus-5-5")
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
