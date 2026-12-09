"use client"

import { Button, Field, FieldLabel, Input, toast } from "@prismshadow/penguin-kit"

export function PatternNotifyToastFieldError() {
  return (
    <form
      className="flex w-full max-w-sm flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        toast.error("Invalid input")
      }}
    >
      <Field>
        <FieldLabel htmlFor="notify-toast-key">OpenRouter API key</FieldLabel>
        <Input id="notify-toast-key" defaultValue="sk-or-v1-8f2c…41d9" />
      </Field>
      <Button type="submit" className="self-start">
        Save
      </Button>
    </form>
  )
}
