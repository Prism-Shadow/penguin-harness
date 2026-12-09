import { Button } from "@prismshadow/penguin-kit"
import { Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

export function PopoverForm() {
  return (
    <>
      <Popover>
        <PopoverTrigger render={<Button variant="outline" />}>
          Edit budget
        </PopoverTrigger>
        <PopoverContent className="w-64" align="start">
          <PopoverHeader>
            <PopoverTitle>Session budget</PopoverTitle>
          </PopoverHeader>
          <FieldGroup className="gap-4">
            <Field orientation="horizontal">
              <FieldLabel htmlFor="form-budget-tokens" className="w-1/2">
                Tokens
              </FieldLabel>
              <Input id="form-budget-tokens" defaultValue="200,000" />
            </Field>
            <Field orientation="horizontal">
              <FieldLabel htmlFor="form-budget-cost" className="w-1/2">
                Cost
              </FieldLabel>
              <Input id="form-budget-cost" defaultValue="$5.00" />
            </Field>
          </FieldGroup>
        </PopoverContent>
      </Popover>
    </>
  )
}
