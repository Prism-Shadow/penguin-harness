"use client"

import * as React from "react"

import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@prismshadow/penguin-kit"

const modes = [
  { value: "agent", label: "Agent" },
  { value: "ask", label: "Ask" },
  { value: "plan", label: "Plan" },
]

export function PromptInputSelectDemo() {
  const [mode, setMode] = React.useState("agent")
  return (
    <div className="mx-auto w-full max-w-lg py-6">
      <PromptInput globalDrop onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea placeholder="Drop a file anywhere on the page, or type..." />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputSelect items={modes} value={mode} onValueChange={(value) => value && setMode(value)}>
              <PromptInputSelectTrigger aria-label="Mode">
                <PromptInputSelectValue />
              </PromptInputSelectTrigger>
              <PromptInputSelectContent>
                {modes.map((item) => (
                  <PromptInputSelectItem key={item.value} value={item.value}>
                    {item.label}
                  </PromptInputSelectItem>
                ))}
              </PromptInputSelectContent>
            </PromptInputSelect>
          </PromptInputTools>
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
