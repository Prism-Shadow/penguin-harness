import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { nameLimits } from "../blocks/demo-data"

export function InputRequired() {
  return (
    <Field>
      <FieldLabel htmlFor="input-required">
        Project name <span className="text-destructive">*</span>
      </FieldLabel>
      <Input id="input-required" required />
      <FieldDescription>{`Shown in the sidebar; ${nameLimits.project.min}–${nameLimits.project.max} characters.`}</FieldDescription>
    </Field>
  )
}
