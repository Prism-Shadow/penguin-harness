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

// Provider marks come from Simple Icons.
import { brandMark } from "../site/brand-mark"
import { composerContext, sessionModels } from "../blocks/demo-data"


// The models a session can pick (demo-data), the same list and marks as the hero.
const providers = [
  {
    name: sessionModels[0].provider,
    models: sessionModels.map(({ id, name, short }) => ({ id: id as string, name, short })),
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
          <PromptInputTextarea placeholder="Ask the agent to change your code…" />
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
                {/* The short name, which the chip keeps down to a 30.5rem composer. */}
                <ModelSelectorName>{current.short}</ModelSelectorName>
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
          <Context
            usedTokens={composerContext.messages + composerContext.tools + composerContext.system}
            maxTokens={composerContext.max}
          >
            <ContextTrigger />
            <ContextContent>
              <ContextContentHeader />
              <ContextContentBody>
                <ContextItem value={composerContext.messages}>Messages</ContextItem>
                <ContextItem value={composerContext.tools}>Tools</ContextItem>
                <ContextItem value={composerContext.system}>System prompt</ContextItem>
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
