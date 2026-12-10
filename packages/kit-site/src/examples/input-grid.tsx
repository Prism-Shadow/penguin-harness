import { Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { person } from "../blocks/demo-data"

export function InputGrid() {
  return (
    <FieldGroup className="grid max-w-sm grid-cols-2">
      <Field>
        <FieldLabel htmlFor="full-name">Name</FieldLabel>
        <Input id="full-name" placeholder={person.name} />
      </Field>
      <Field>
        <FieldLabel htmlFor="display-name">Display name</FieldLabel>
        <Input id="display-name" placeholder="Mia" />
      </Field>
    </FieldGroup>
  )
}
