"use client"

import * as React from "react"

import { Field, FieldDescription, FieldError, FieldLabel, TagInput } from "@prismshadow/penguin-kit"

import { teammateList, teammates } from "../blocks/demo-data"

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// Mia invites her teammates, none of them in a Project yet: there are three to invite.
export default function TagInputValidation() {
  const [emails, setEmails] = React.useState([teammates.mira.email])
  const [error, setError] = React.useState("")
  return (
    <Field className="max-w-sm" data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor="invite">Invite teammates</FieldLabel>
      <TagInput
        id="invite"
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
        max={teammateList.length}
        aria-invalid={error ? true : undefined}
        placeholder="Add an email…"
      />
      {error ? <FieldError>{error}</FieldError> : <FieldDescription>{`Up to ${teammateList.length} teammates.`}</FieldDescription>}
    </Field>
  )
}
