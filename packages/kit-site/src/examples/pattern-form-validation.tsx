"use client"

import * as React from "react"

import { Button, Field, FieldDescription, FieldError, FieldLabel, Input } from "@prismshadow/penguin-kit"

function check(name: string, key: string) {
  return {
    name: name.trim() ? undefined : "Enter a name for the provider.",
    key: key.startsWith("sk-") ? undefined : (
      <>
        This key is missing <code className="font-mono">sk-</code> at the start. Copy the whole key from the provider’s console.
      </>
    ),
  }
}

export function PatternFormValidation() {
  const [name, setName] = React.useState("")
  const [key, setKey] = React.useState("")
  // Nothing is checked until the first submit; after it, each field is rechecked as it changes.
  const [submitted, setSubmitted] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const errors: Partial<ReturnType<typeof check>> = submitted ? check(name, key) : {}
  const nameRef = React.useRef<HTMLInputElement>(null)
  const keyRef = React.useRef<HTMLInputElement>(null)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    const next = check(name, key)
    if (next.name) return nameRef.current?.focus()
    if (next.key) return keyRef.current?.focus()
    setSaved(true)
  }

  return (
    <form noValidate onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="provider-name">Name</FieldLabel>
        <Input id="provider-name" ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} />
        {errors.name ? <FieldError>{errors.name}</FieldError> : null}
      </Field>
      <Field data-invalid={errors.key ? true : undefined}>
        <FieldLabel htmlFor="provider-key">API key</FieldLabel>
        <FieldDescription id="provider-key-hint">
          Starts with <code className="font-mono">sk-</code>. Stored on this machine only.
        </FieldDescription>
        <Input
          id="provider-key"
          ref={keyRef}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          aria-invalid={!!errors.key}
          aria-describedby="provider-key-hint"
          autoComplete="off"
        />
        {errors.key ? <FieldError>{errors.key}</FieldError> : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="provider-url">
          Base URL <span className="text-muted-foreground font-normal">(optional)</span>
        </FieldLabel>
        <Input id="provider-url" />
      </Field>
      <div className="flex items-center justify-end gap-3">
        <span role="status" className="text-muted-foreground text-sm">
          {saved ? "Added" : ""}
        </span>
        <Button type="submit">Add provider</Button>
      </div>
    </form>
  )
}
