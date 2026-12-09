"use client"

import * as React from "react"

import {
  ContextUsage,
  ContextUsageBody,
  ContextUsageContent,
  ContextUsageHeader,
  ContextUsageItem,
  ContextUsageTrigger,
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
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputStatus,
} from "@prismshadow/penguin-kit"

const providers = [
  {
    name: "Anthropic",
    models: [
      { id: "claude-opus-4-5", name: "Claude Opus 4.5" },
      { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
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
        <PromptInputTextarea placeholder="Ask the agent to change your code..." />
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
            <ModelSelector value={model} onValueChange={setModel}>
              <ModelSelectorTrigger aria-label={`${current.name}, model`}>
                <ModelSelectorLogo provider={current.provider} />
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
                          <ModelSelectorLogo provider={provider.name} />
                          <ModelSelectorName>{item.name}</ModelSelectorName>
                        </ModelSelectorItem>
                      ))}
                    </ModelSelectorGroup>
                  ))}
                </ModelSelectorList>
              </ModelSelectorContent>
            </ModelSelector>
          </PromptInputTools>
          <ContextUsage used={42_600} max={200_000}>
            <ContextUsageTrigger />
            <ContextUsageContent>
              <ContextUsageHeader />
              <ContextUsageBody>
                <ContextUsageItem value={31_200}>Messages</ContextUsageItem>
                <ContextUsageItem value={9_800}>Tools</ContextUsageItem>
                <ContextUsageItem value={1_600}>System prompt</ContextUsageItem>
              </ContextUsageBody>
            </ContextUsageContent>
          </ContextUsage>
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
