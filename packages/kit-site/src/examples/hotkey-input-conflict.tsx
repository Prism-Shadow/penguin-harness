"use client"

import * as React from "react"

import { Field, FieldError, FieldLabel, HotkeyInput } from "@prismshadow/penguin-kit"

const taken = ["mod+k", "mod+shift+p"]

export default function HotkeyInputConflict() {
  const [hotkey, setHotkey] = React.useState("mod+shift+p")
  const conflict = taken.includes(hotkey)
  return (
    <Field className="max-w-xs" data-invalid={conflict || undefined}>
      <FieldLabel htmlFor="new-session-hotkey">New session</FieldLabel>
      <HotkeyInput id="new-session-hotkey" value={hotkey} onValueChange={setHotkey} aria-invalid={conflict || undefined} />
      {conflict ? <FieldError>Already used by Command palette.</FieldError> : null}
    </Field>
  )
}
