"use client"

import * as React from "react"
import { CheckIcon, ShieldIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Kbd,
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@prismshadow/penguin-kit"

// Each mode says what it still asks about. Deny rules apply in every mode.
const modes = [
  { id: "ask", name: "Always ask", asks: "Asks before every edit and command." },
  { id: "reads", name: "Allow reads", asks: "Reads without asking; asks before edits and commands." },
  { id: "edits", name: "Allow edits", asks: "Edits project files without asking; asks before commands." },
  { id: "auto", name: "Auto-review", asks: "A model checks each call and stops risky ones." },
  { id: "all", name: "Allow all", asks: "Asks about nothing. Deny rules still apply." },
]

export function PatternPermissionModes() {
  const [mode, setMode] = React.useState("ask")
  const current = modes.find((m) => m.id === mode) ?? modes[0]

  // Shift+Tab in the composer steps to the next mode.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Tab" && event.shiftKey) {
      event.preventDefault()
      setMode((id) => modes[(modes.findIndex((m) => m.id === id) + 1) % modes.length].id)
    }
  }

  return (
    <div className="w-full max-w-md" onKeyDown={onKeyDown}>
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea placeholder="Ask the agent…" />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <DropdownMenu>
              <DropdownMenuTrigger render={<PromptInputButton />}>
                <ShieldIcon />
                {current.name}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                {modes.map((m) => (
                  <DropdownMenuItem key={m.id} onClick={() => setMode(m.id)} className="items-start">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{m.name}</span>
                      <span className="text-muted-foreground text-xs">{m.asks}</span>
                    </span>
                    {m.id === mode ? <CheckIcon className="mt-0.5" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              <Kbd>⇧</Kbd>
              <Kbd>Tab</Kbd>
            </span>
          </PromptInputTools>
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
