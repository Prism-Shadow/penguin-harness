import { Field, FieldLabel, PasswordInput } from "@prismshadow/penguin-kit"

export default function PasswordInputDisabled() {
  return (
    <Field className="max-w-xs" data-disabled>
      <FieldLabel htmlFor="password-disabled">Password</FieldLabel>
      <PasswordInput id="password-disabled" defaultValue="managed-by-sso" disabled />
    </Field>
  )
}
