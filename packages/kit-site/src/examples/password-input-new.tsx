"use client"

import * as React from "react"

import { Button, Field, FieldDescription, FieldError, FieldGroup, FieldLabel, PasswordInput } from "@prismshadow/penguin-kit"

import { passwordMinLength } from "../blocks/demo-data"

export default function PasswordInputNew() {
  const [visible, setVisible] = React.useState(false)
  const [next, setNext] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const mismatch = confirm !== "" && confirm !== next
  return (
    <form className="w-full max-w-xs" onSubmit={(event) => event.preventDefault()}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="password-new">New password</FieldLabel>
          <PasswordInput
            id="password-new"
            autoComplete="new-password"
            visible={visible}
            onVisibleChange={setVisible}
            value={next}
            onChange={(event) => setNext(event.currentTarget.value)}
          />
          <FieldDescription>{`At least ${passwordMinLength} characters`}</FieldDescription>
        </Field>
        <Field data-invalid={mismatch || undefined}>
          <FieldLabel htmlFor="password-confirm">Confirm password</FieldLabel>
          <PasswordInput
            id="password-confirm"
            autoComplete="new-password"
            visible={visible}
            onVisibleChange={setVisible}
            value={confirm}
            onChange={(event) => setConfirm(event.currentTarget.value)}
            aria-invalid={mismatch || undefined}
          />
          <FieldError>{mismatch ? "The passwords do not match." : null}</FieldError>
        </Field>
        <Button type="submit" disabled={next.length < passwordMinLength || confirm !== next}>
          Change password
        </Button>
      </FieldGroup>
    </form>
  )
}
