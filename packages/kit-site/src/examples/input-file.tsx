import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { uploadLimits } from "../blocks/demo-data"

export function InputFile() {
  return (
    <Field>
      <FieldLabel htmlFor="picture">Picture</FieldLabel>
      <Input id="picture" type="file" />
      <FieldDescription>{`PNG or JPG, up to ${uploadLimits.avatarMb} MB`}</FieldDescription>
    </Field>
  )
}
