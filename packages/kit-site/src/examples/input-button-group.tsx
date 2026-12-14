import { Button, ButtonGroup, Field, FieldLabel, Input } from "@prismshadow/penguin-kit"

export function InputButtonGroup() {
  return (
    <Field>
      <FieldLabel htmlFor="input-button-group">Search</FieldLabel>
      <ButtonGroup>
        <Input id="input-button-group" placeholder="Search sessions…" />
        <Button variant="outline">Search</Button>
      </ButtonGroup>
    </Field>
  )
}
