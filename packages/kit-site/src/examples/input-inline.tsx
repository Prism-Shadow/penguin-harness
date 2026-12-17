import { Button, Field, Input } from "@prismshadow/penguin-kit"

export function InputInline() {
  return (
    <Field orientation="horizontal">
      <Input type="search" placeholder="Search chats…" />
      <Button>Search</Button>
    </Field>
  )
}
