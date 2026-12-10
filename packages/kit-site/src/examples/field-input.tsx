import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { nameLimits, passwordMinLength, person } from "../blocks/demo-data"

export default function FieldInput() {
  return (
    <FieldSet className="w-full max-w-xs">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="username">Username</FieldLabel>
          <Input id="username" type="text" placeholder={person.username} />
          <FieldDescription>{`${nameLimits.username.min}–${nameLimits.username.max} characters; letters, digits and _`}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <FieldDescription>{`At least ${passwordMinLength} characters`}</FieldDescription>
          <Input id="password" type="password" placeholder="••••••••" />
        </Field>
      </FieldGroup>
    </FieldSet>
  )
}
