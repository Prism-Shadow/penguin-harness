"use client"

import * as React from "react"

import {
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentHeader,
  ContextItem,
  ContextTrigger,
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorLogo,
  ModelSelectorName,
  ModelSelectorTrigger,
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputStatus,
} from "@prismshadow/penguin-kit"

// Provider marks come from Simple Icons; with no mark (OpenAI) the logo shows the initial.
import { brandMark } from "../site/brand-mark"


const providers = [
  {
    name: "Anthropic",
    models: [
      { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
    ],
  },
  {
    name: "OpenAI",
    models: [
      { id: "gpt-5", name: "GPT-5" },
      { id: "gpt-5-mini", name: "GPT-5 mini" },
    ],
  },
]

const models = providers.flatMap((provider) =>
  provider.models.map((model) => ({ ...model, provider: provider.name }))
)

export function PromptInputDemo() {
  const [model, setModel] = React.useState(models[0].id)
  const [status, setStatus] = React.useState<PromptInputStatus>("ready")
  const timer = React.useRef<number>(undefined)
  const current = models.find((item) => item.id === model) ?? models[0]

  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <div className="mx-auto w-full max-w-lg py-6">
      <PromptInput
        onSubmit={() => {
          setStatus("streaming")
          timer.current = window.setTimeout(() => setStatus("ready"), 3000)
        }}
      >
        <PromptInputHeader>
          <PromptInputAttachments />
        </PromptInputHeader>
        <PromptInputBody>
          <PromptInputTextarea placeholder="Ask the agent to change your code..." />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
            <ModelSelector value={model} onValueChange={setModel}>
              <ModelSelectorTrigger>
                <ModelSelectorLogo provider={current.provider}>{brandMark(current.provider)}</ModelSelectorLogo>
                <ModelSelectorName>{current.name}</ModelSelectorName>
              </ModelSelectorTrigger>
              <ModelSelectorContent>
                <ModelSelectorInput />
                <ModelSelectorList>
                  <ModelSelectorEmpty />
                  {providers.map((provider) => (
                    <ModelSelectorGroup key={provider.name} heading={provider.name}>
                      {provider.models.map((item) => (
                        <ModelSelectorItem key={item.id} value={item.id} keywords={[item.name]}>
                          <ModelSelectorLogo provider={provider.name}>{brandMark(provider.name)}</ModelSelectorLogo>
                          <ModelSelectorName>{item.name}</ModelSelectorName>
                        </ModelSelectorItem>
                      ))}
                    </ModelSelectorGroup>
                  ))}
                </ModelSelectorList>
              </ModelSelectorContent>
            </ModelSelector>
          </PromptInputTools>
          <Context usedTokens={42_600} maxTokens={200_000}>
            <ContextTrigger />
            <ContextContent>
              <ContextContentHeader />
              <ContextContentBody>
                <ContextItem value={31_200}>Messages</ContextItem>
                <ContextItem value={9_800}>Tools</ContextItem>
                <ContextItem value={1_600}>System prompt</ContextItem>
              </ContextContentBody>
            </ContextContent>
          </Context>
          <PromptInputSubmit
            status={status}
            onStop={() => {
              window.clearTimeout(timer.current)
              setStatus("ready")
            }}
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
