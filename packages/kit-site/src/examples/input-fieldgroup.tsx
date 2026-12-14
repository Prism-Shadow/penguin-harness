import { Button } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { person } from "../blocks/demo-data"

export function InputFieldgroup() {
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="fieldgroup-name">Name</FieldLabel>
        <Input id="fieldgroup-name" placeholder={person.name} />
      </Field>
      <Field>
        <FieldLabel htmlFor="fieldgroup-email">Email</FieldLabel>
        <Input
          id="fieldgroup-email"
          type="email"
          placeholder={person.email}
        />
        <FieldDescription>Run reports go here.</FieldDescription>
      </Field>
      <Field orientation="horizontal" className="justify-end">
        <Button type="reset" variant="outline">
          Reset
        </Button>
        <Button type="submit">Submit</Button>
      </Field>
    </FieldGroup>
  )
}
