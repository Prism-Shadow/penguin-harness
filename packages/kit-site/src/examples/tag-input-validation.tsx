"use client"

import * as React from "react"

import { Field, FieldDescription, FieldError, FieldLabel, TagInput } from "@prismshadow/penguin-kit"

import { person } from "../blocks/demo-data"

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export default function TagInputValidation() {
  const [emails, setEmails] = React.useState([person.email])
  const [error, setError] = React.useState("")
  return (
    <Field className="max-w-sm" data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor="reviewers">Reviewers</FieldLabel>
      <TagInput
        id="reviewers"
        value={emails}
        onValueChange={(next) => {
          setEmails(next)
          setError("")
        }}
        validate={(tag) => {
          const ok = EMAIL.test(tag)
          setError(ok ? "" : `${tag} is not an email address.`)
          return ok
        }}
        max={5}
        aria-invalid={error ? true : undefined}
        placeholder="Add an email…"
      />
      {error ? <FieldError>{error}</FieldError> : <FieldDescription>Up to 5 reviewers.</FieldDescription>}
    </Field>
  )
}
