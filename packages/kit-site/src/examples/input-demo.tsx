import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

export function InputDemo() {
  return (
    <Field>
      <FieldLabel htmlFor="input-demo-api-key">API key</FieldLabel>
      <Input id="input-demo-api-key" type="password" placeholder="sk-..." />
      <FieldDescription>Used by every session in this Project.</FieldDescription>
    </Field>
  )
}
