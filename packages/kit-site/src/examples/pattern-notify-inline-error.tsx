"use client"

import * as React from "react"

import { Button, Field, FieldDescription, FieldError, FieldLabel, Input } from "@prismshadow/penguin-kit"

export function PatternNotifyInlineError() {
  const [checked, setChecked] = React.useState(false)
  return (
    <form
      className="flex w-full max-w-sm flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setChecked(true)
      }}
    >
      <Field data-invalid={checked || undefined}>
        <FieldLabel htmlFor="notify-inline-key">OpenRouter API key</FieldLabel>
        <Input id="notify-inline-key" defaultValue="sk-or-v1-8f2c…41d9" aria-invalid={checked || undefined} />
        {checked ? (
          <FieldError>This key was revoked. Create a new one in the OpenRouter console and paste it here.</FieldError>
        ) : (
          <FieldDescription>Checked against OpenRouter when you save.</FieldDescription>
        )}
      </Field>
      <Button type="submit" className="self-start">
        Save
      </Button>
    </form>
  )
}
