import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { person } from "../blocks/demo-data"

export function InputField() {
  return (
    <Field>
      <FieldLabel htmlFor="input-field-username">Username</FieldLabel>
      <Input
        id="input-field-username"
        type="text"
        placeholder={person.username}
      />
      <FieldDescription>3–20 characters; letters, digits and _</FieldDescription>
    </Field>
  )
}
