import { Field, FieldDescription, FieldLabel, Input } from "@prismshadow/penguin-kit"

export function InputDemo() {
  return (
    <Field>
      <FieldLabel htmlFor="input-demo-base-url">Base URL</FieldLabel>
      <Input id="input-demo-base-url" type="url" placeholder="https://…" />
      <FieldDescription>Used by every session in this Project.</FieldDescription>
    </Field>
  )
}
