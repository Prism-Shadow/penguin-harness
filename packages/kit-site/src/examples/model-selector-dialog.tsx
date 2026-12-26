"use client"

import * as React from "react"

import {
  Button,
  Kbd,
  KbdGroup,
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

// Provider marks come from Simple Icons; with no mark the logo shows the box glyph.
import { brandMark } from "../site/brand-mark"


const models = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", providers: ["Anthropic"] },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", providers: ["Anthropic"] },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", providers: ["Anthropic"] },
  { id: "gpt-5", name: "GPT-5", providers: ["OpenAI"] },
]

export function ModelSelectorDialogDemo() {
  const [open, setOpen] = React.useState(false)
  const [model, setModel] = React.useState("claude-sonnet-5-5")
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
        Switch model <KbdGroup><Kbd>⇧</Kbd><Kbd>⌘</Kbd><Kbd>M</Kbd></KbdGroup>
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
                    <ModelSelectorLogo key={provider} provider={provider}>
                      {brandMark(provider)}
                    </ModelSelectorLogo>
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
