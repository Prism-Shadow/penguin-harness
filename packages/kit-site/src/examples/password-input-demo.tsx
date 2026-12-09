import { Field, FieldDescription, FieldLabel, PasswordInput } from "@prismshadow/penguin-kit"

export default function PasswordInputDemo() {
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="password-demo">Password</FieldLabel>
      <PasswordInput id="password-demo" defaultValue="correct-horse-battery" />
      <FieldDescription>The eye shows what you typed; focus stays in the field.</FieldDescription>
    </Field>
  )
}
