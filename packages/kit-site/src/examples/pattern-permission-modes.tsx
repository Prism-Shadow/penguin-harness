"use client"

import * as React from "react"
import { ShieldIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
  { id: "ask", name: "Always ask", asks: "Asks before every call, reads included." },
  {
    id: "reads",
    name: "Allow reads",
    asks: "Reads without asking; asks before edits and commands.",
  },
  {
    id: "edits",
    name: "Allow edits",
    asks: "Edits project files without asking; asks before commands.",
  },
  { id: "auto", name: "Auto-review", asks: "Asks only when a model flags a call as risky." },
  { id: "all", name: "Allow all", asks: "Asks about nothing. Deny rules still apply." },
]

export function PatternPermissionModes() {
  const [mode, setMode] = React.useState("ask")
  const current = modes.find((m) => m.id === mode) ?? modes[0]

  // Shift+Tab in the composer's text field steps to the next mode. This takes over reverse tabbing
  // in that one field only; every other control keeps it.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Tab" && event.shiftKey) {
      event.preventDefault()
      setMode((id) => modes[(modes.findIndex((m) => m.id === id) + 1) % modes.length].id)
    }
  }

  return (
    <div className="w-full max-w-md">
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea placeholder="Ask the agent…" onKeyDown={onKeyDown} />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <DropdownMenu>
              <DropdownMenuTrigger render={<PromptInputButton />}>
                <ShieldIcon />
                <span className="sr-only">Permission mode: </span>
                {current.name}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72">
                <DropdownMenuRadioGroup value={mode} onValueChange={(value) => setMode(value as string)}>
                  {modes.map((m) => (
                    <DropdownMenuRadioItem key={m.id} value={m.id} className="items-start">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">{m.name}</span>
                        <span className="text-muted-foreground text-xs">{m.asks}</span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              <Kbd>⇧</Kbd>
              <Kbd>Tab</Kbd>
              next mode
            </span>
            <span className="sr-only" role="status">
              {current.name}
            </span>
          </PromptInputTools>
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}
