"use client"

import * as React from "react"

import {
  Button,
  Kbd,
  ModelSelectorDialog,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorLogo,
  ModelSelectorLogoGroup,
  ModelSelectorName,
} from "@prismshadow/penguin-kit"

const models = [
  { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", providers: ["Anthropic", "Amazon Bedrock"] },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", providers: ["Anthropic"] },
  { id: "gpt-5", name: "GPT-5", providers: ["OpenAI", "Azure"] },
]

export function ModelSelectorDialogDemo() {
  const [open, setOpen] = React.useState(false)
  const [model, setModel] = React.useState(models[0].id)
  const current = models.find((item) => item.id === model) ?? models[0]

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "m" && (event.metaKey || event.ctrlKey) && event.shiftKey) {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  return (
    <div className="flex flex-col items-center gap-3 py-6">
      <Button variant="outline" onClick={() => setOpen(true)}>
        Switch model <Kbd>⇧⌘M</Kbd>
      </Button>
      <p className="text-muted-foreground text-sm">Running on {current.name}</p>
      <ModelSelectorDialog open={open} onOpenChange={setOpen} value={model} onValueChange={setModel}>
        <ModelSelectorInput />
        <ModelSelectorList>
          <ModelSelectorEmpty />
          <ModelSelectorGroup heading="Models">
            {models.map((item) => (
              <ModelSelectorItem key={item.id} value={item.id} keywords={[item.name, ...item.providers]}>
                <ModelSelectorLogoGroup>
                  {item.providers.map((provider) => (
                    <ModelSelectorLogo key={provider} provider={provider} />
                  ))}
                </ModelSelectorLogoGroup>
                <ModelSelectorName>{item.name}</ModelSelectorName>
              </ModelSelectorItem>
            ))}
          </ModelSelectorGroup>
        </ModelSelectorList>
      </ModelSelectorDialog>
    </div>
  )
}
