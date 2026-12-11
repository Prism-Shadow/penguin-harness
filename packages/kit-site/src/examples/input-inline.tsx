import { Button } from "@prismshadow/penguin-kit"
import { Field } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

export function InputInline() {
  return (
    <Field orientation="horizontal">
      <Input type="search" placeholder="Search sessions…" />
      <Button>Search</Button>
    </Field>
  )
}
