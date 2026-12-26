import { Field, FieldLabel, PasswordInput } from "@prismshadow/penguin-kit"

export default function PasswordInputDemo() {
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="password-demo">Password</FieldLabel>
      <PasswordInput id="password-demo" defaultValue="correct-horse-battery" />
    </Field>
  )
}
