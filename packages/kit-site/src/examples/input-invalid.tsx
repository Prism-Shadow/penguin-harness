import {
  Field,
  FieldError,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

export function InputInvalid() {
  return (
    <Field data-invalid>
      <FieldLabel htmlFor="input-invalid">Email</FieldLabel>
      <Input id="input-invalid" type="email" defaultValue="mira@" aria-invalid />
      <FieldError>Enter a full address, such as mira@example.com.</FieldError>
    </Field>
  )
}
