"use client"

import * as React from "react"

import { Field, FieldDescription, FieldLabel, HotkeyInput } from "@prismshadow/penguin-kit"

export default function HotkeyInputDemo() {
  const [hotkey, setHotkey] = React.useState("mod+k")
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="palette-hotkey">Open command palette</FieldLabel>
      <HotkeyInput id="palette-hotkey" value={hotkey} onValueChange={setHotkey} />
      <FieldDescription>Stored as {hotkey ? <code>{hotkey}</code> : "nothing"}.</FieldDescription>
    </Field>
  )
}
