import { Button, Field, Input } from "@prismshadow/penguin-kit"

export function InputInline() {
  return (
    <Field orientation="horizontal">
      <Input type="search" placeholder="Search sessions…" />
      <Button>Search</Button>
    </Field>
  )
}
